/**
 * @file 提供外部插件隔离后端 Worker 与 Tier 2 流式 Extension Host 进程宿主。
 * @implementation 兼容 Tier 1 短调用（256MB），并为 Tier 2（512MB）提供双向 host-call IPC、256 KiB Credit 窗口多路复用 stream.*、心跳探活、空闲 TTL / LRU 并发上限淘汰、连续崩溃指数退避熔断、WS 单次票据管理与 plugins.worker.status SSE 广播。
 * @updated 2026-12-25T10:02:00-08:00
 */
import { fork, type ChildProcess, type ForkOptions } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  ATELIER_HOST_VERSION,
  checkAtelierEngineCompatibility,
  computeLatencyPercentile,
  PLUGIN_STREAM_WINDOW_BYTES,
  type PluginWorkerDiagnostics,
  type PluginWsTicketResponse,
} from '#shared/plugins/index.js';
import type { HostServiceContainer } from '../host-services/index.js';
import type { PluginLifecycleService } from '../types.js';
import { createWorkerHostCallSession, type WorkerHostCallSession } from './worker-host-calls.js';
import {
  isWorkerBroadcastEventMessage,
  isWorkerHostCallMessage,
  isWorkerPongMessage,
  isWorkerRpcResponse,
  isWorkerStreamChunkMessage,
  isWorkerStreamEndMessage,
  isWorkerStreamErrorMessage,
  isWorkerStreamOpenedMessage,
  measureStreamPayloadBytes,
  TIER2_WORKER_PRELOAD_DATA_URL,
} from './worker-protocol.js';
import { createPluginWsTicketManager, type ConsumedPluginWsTicket } from './ws-tickets.js';
import { DEFAULT_PLUGIN_DATA_QUOTA_BYTES, ensurePluginDataScopeDir } from './plugin-data-paths.js';

const DIGEST_64_HEX = /^[a-f0-9]{64}$/u;

export interface PluginWorkerStreamHandlers {
  onOpened?(): void;
  onChunk(data: unknown, bytes: number): void;
  onEnd?(result?: unknown): void;
  onError?(error: { code: string; message: string }): void;
}

export interface PluginWorkerStreamHandle {
  readonly streamId: string;
  ack(bytes: number): void;
  cancel(): void;
}

interface PendingWorkerCall {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

interface ActiveWorkerStream {
  readonly streamId: string;
  unackedBytes: number;
  readonly handlers: PluginWorkerStreamHandlers;
}

interface CrashCircuitState {
  consecutiveCrashes: number;
  cooldownUntil: number;
}

const MAX_LATENCY_SAMPLES = 64;
const MAX_DIAGNOSTIC_ERROR_LENGTH = 200;

interface WorkerDiagnosticsAccumulator {
  callCount: number;
  errorCount: number;
  latencies: number[];
  latencyCursor: number;
  crashCount: number;
  crashReasonRecorded: boolean;
  lastError: string | null;
  lastCallAt: number | null;
}

interface ActiveWorker {
  readonly key: string;
  readonly pluginId: string;
  readonly projectId: string | null;
  readonly isTier2: boolean;
  readonly installDir: string;
  readonly child: ChildProcess;
  readonly pending: Map<string, PendingWorkerCall>;
  readonly streams: Map<string, ActiveWorkerStream>;
  readonly hostCalls: WorkerHostCallSession;
  lastActiveAt: number;
  lastPingAt: number;
  lastPongAt: number;
  intentionalStopReason?: string;
  monitorTimer?: ReturnType<typeof setInterval>;
  unregisterLifecycle?: () => void;
}

export interface ExternalPluginWorkerHost {
  call(
    pluginId: string,
    method: string,
    params?: unknown,
    options?: {
      projectId?: string | null;
      timeoutMs?: number;
      signal?: AbortSignal;
      expectedDigest?: string;
    },
  ): Promise<unknown>;
  openStream(
    pluginId: string,
    request: {
      streamId?: string;
      method: string;
      params?: unknown;
      projectId?: string | null;
    },
    handlers: PluginWorkerStreamHandlers,
  ): Promise<PluginWorkerStreamHandle>;
  subscribeWorkerEvents(
    pluginId: string,
    projectId: string | null,
    listener: (event: { event: string; payload?: unknown }) => void,
  ): () => void;
  bindHostServices(hostServices: HostServiceContainer): void;
  issueWsTicket(
    pluginId: string,
    input: { projectId?: string | null; origin: string },
  ): PluginWsTicketResponse;
  consumeWsTicket(token: string, expectedPluginId: string, origin: string): ConsumedPluginWsTicket;
  resetCircuit(pluginId: string, projectId?: string | null): void;
  activeWorkerCount(filter?: { tier2Only?: boolean }): number;
  terminate(pluginId: string): void;
  terminateAndWait(pluginId: string, timeoutMs?: number): Promise<void>;
  terminateAll(): void;
  isRunning(pluginId: string): boolean;
  getDiagnostics(): PluginWorkerDiagnostics[];
}

export interface CreateExternalPluginWorkerHostOptions {
  lifecycle: PluginLifecycleService;
  dataDir?: string;
  pluginDataQuotaBytes?: number;
  gracefulShutdownTimeoutMs?: number;
  hostServices?: HostServiceContainer;
  emitEvent?: (
    runId: string,
    sessionId: string,
    type: string,
    payload: Record<string, unknown>,
  ) => void;
  defaultTimeoutMs?: number;
  maxTier2Workers?: number;
  idleTtlMs?: number;
  heartbeatIntervalMs?: number;
  heartbeatTimeoutMs?: number;
  streamWindowBytes?: number;
  maxConsecutiveCrashes?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  ticketTtlMs?: number;
  now?: () => number;
  forkImpl?: (modulePath: string, args: readonly string[], options: ForkOptions) => ChildProcess;
}

function workerKey(pluginId: string, projectId?: string | null): string {
  return `${pluginId}::${projectId ? `project:${projectId}` : 'global'}`;
}

export function createExternalPluginWorkerHost(
  options: CreateExternalPluginWorkerHostOptions,
): ExternalPluginWorkerHost {
  const {
    lifecycle,
    dataDir,
    pluginDataQuotaBytes = DEFAULT_PLUGIN_DATA_QUOTA_BYTES,
    gracefulShutdownTimeoutMs = 400,
    emitEvent,
    defaultTimeoutMs = 10_000,
    maxTier2Workers = 4,
    idleTtlMs = 10 * 60 * 1000,
    heartbeatIntervalMs = 10_000,
    heartbeatTimeoutMs = 30_000,
    streamWindowBytes = PLUGIN_STREAM_WINDOW_BYTES,
    maxConsecutiveCrashes = 3,
    baseBackoffMs = 1_000,
    maxBackoffMs = 30_000,
    ticketTtlMs,
    now = () => Date.now(),
    forkImpl = fork,
  } = options;

  let boundHostServices: HostServiceContainer | undefined = options.hostServices;
  const workers = new Map<string, ActiveWorker>();
  const pendingSpawns = new Map<string, { isTier2: boolean; promise: Promise<ActiveWorker> }>();
  const stoppingWorkers = new Map<string, Promise<void>>();
  const spawnEpoch = new Map<string, number>();
  const crashStates = new Map<string, CrashCircuitState>();
  const diagnosticsByPlugin = new Map<string, WorkerDiagnosticsAccumulator>();

  function getOrCreateDiagnostics(pluginId: string): WorkerDiagnosticsAccumulator {
    let acc = diagnosticsByPlugin.get(pluginId);
    if (!acc) {
      acc = {
        callCount: 0,
        errorCount: 0,
        latencies: [],
        latencyCursor: 0,
        crashCount: 0,
        crashReasonRecorded: false,
        lastError: null,
        lastCallAt: null,
      };
      diagnosticsByPlugin.set(pluginId, acc);
    }
    return acc;
  }

  function truncateDiagnosticError(message: string): string {
    const normalized = message.replace(/\s+/g, ' ').trim();
    if (normalized.length <= MAX_DIAGNOSTIC_ERROR_LENGTH) return normalized;
    return `${normalized.slice(0, MAX_DIAGNOSTIC_ERROR_LENGTH - 1)}…`;
  }

  function recordRpcDiagnostic(
    pluginId: string,
    durationMs: number,
    finishedAt: number,
    error?: unknown,
  ): void {
    const acc = getOrCreateDiagnostics(pluginId);
    acc.callCount += 1;
    acc.lastCallAt = finishedAt;
    const boundedDuration = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
    if (acc.latencies.length < MAX_LATENCY_SAMPLES) {
      acc.latencies.push(boundedDuration);
    } else {
      acc.latencies[acc.latencyCursor] = boundedDuration;
      acc.latencyCursor = (acc.latencyCursor + 1) % MAX_LATENCY_SAMPLES;
    }
    if (error !== undefined) {
      acc.errorCount += 1;
      const isCrashRejection =
        error instanceof AppError &&
        (error.code === 'PLUGIN_WORKER_EXITED' || error.code === 'PLUGIN_WORKER_HEARTBEAT_TIMEOUT');
      if (isCrashRejection && acc.crashReasonRecorded && acc.lastError) {
        // Keep crashReasonRecorded true so all concurrent pending RPCs rejected by the same crash
        // preserve the structured crash reason until a subsequent non-crash RPC settles.
      } else {
        acc.crashReasonRecorded = false;
        const rawMessage = error instanceof Error ? error.message : String(error);
        acc.lastError = truncateDiagnosticError(rawMessage || 'Unknown worker error');
      }
    } else {
      acc.crashReasonRecorded = false;
    }
  }
  const eventSubscribers = new Map<
    string,
    Set<(event: { event: string; payload?: unknown }) => void>
  >();

  const ticketManager = createPluginWsTicketManager({
    lifecycle,
    ttlMs: ticketTtlMs,
    now,
  });

  function emitWorkerStatus(payload: Record<string, unknown>): void {
    emitEvent?.(`plugin-worker-${randomUUID()}`, '', 'plugins.worker.status', payload);
  }

  function isWorkerBusy(worker: ActiveWorker): boolean {
    if (worker.pending.size > 0 || worker.streams.size > 0) return true;
    if (worker.hostCalls.hasActiveResources()) return true;
    if (
      worker.projectId &&
      boundHostServices?.hasActivePluginTerminals(worker.pluginId, worker.projectId)
    ) {
      return true;
    }
    return false;
  }

  function sendSafe(child: ChildProcess, payload: Record<string, unknown>): boolean {
    if (!child.connected) return false;
    try {
      child.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  function cleanupWorkerResources(worker: ActiveWorker, error: Error): void {
    if (worker.monitorTimer !== undefined) {
      clearInterval(worker.monitorTimer);
      worker.monitorTimer = undefined;
    }
    worker.unregisterLifecycle?.();
    worker.hostCalls.dispose();

    for (const call of worker.pending.values()) {
      clearTimeout(call.timer);
      call.reject(error);
    }
    worker.pending.clear();

    const errCode = error instanceof AppError ? error.code : 'PLUGIN_WORKER_TERMINATED';
    for (const stream of worker.streams.values()) {
      try {
        stream.handlers.onError?.({ code: errCode, message: error.message });
      } catch {
        /* Isolate stream subscriber errors. */
      }
    }
    worker.streams.clear();
  }

  function recordUnexpectedCrash(
    key: string,
    pluginId: string,
    projectId: string | null,
    reason: string,
  ): void {
    const acc = getOrCreateDiagnostics(pluginId);
    acc.crashCount += 1;
    acc.crashReasonRecorded = true;
    acc.lastError = truncateDiagnosticError(reason);

    const current = crashStates.get(key) ?? { consecutiveCrashes: 0, cooldownUntil: 0 };
    current.consecutiveCrashes += 1;
    if (current.consecutiveCrashes >= maxConsecutiveCrashes) {
      const exponent = Math.min(10, current.consecutiveCrashes - maxConsecutiveCrashes);
      const backoffMs = Math.min(maxBackoffMs, baseBackoffMs * 2 ** exponent);
      current.cooldownUntil = now() + backoffMs;
      crashStates.set(key, current);
      emitWorkerStatus({
        pluginId,
        projectId,
        status: 'circuit-open',
        reason,
        crashCount: current.consecutiveCrashes,
        retryAfterMs: backoffMs,
      });
    } else {
      crashStates.set(key, current);
      emitWorkerStatus({
        pluginId,
        projectId,
        status: 'crashed',
        reason,
        crashCount: current.consecutiveCrashes,
      });
    }
  }

  function killWorkerByKey(
    key: string,
    pluginId: string,
    reason?: Error,
    stopTag = 'terminated',
  ): void {
    spawnEpoch.set(key, (spawnEpoch.get(key) ?? 0) + 1);
    pendingSpawns.delete(key);
    const worker = workers.get(key);
    if (!worker) return;
    worker.intentionalStopReason = stopTag;
    workers.delete(key);
    cleanupWorkerResources(
      worker,
      reason ??
        new AppError('PLUGIN_WORKER_TERMINATED', `插件「${pluginId}」后台进程已终止。`, 503),
    );
    try {
      worker.child.kill('SIGKILL');
    } catch {
      /* Child may already have exited. */
    }
    if (worker.isTier2) {
      emitWorkerStatus({
        pluginId,
        projectId: worker.projectId,
        status: 'stopped',
        reason: stopTag,
      });
    }
  }

  async function gracefulStopWorkerByKey(
    key: string,
    pluginId: string,
    reason?: Error,
    stopTag = 'terminated',
    timeoutMs = gracefulShutdownTimeoutMs,
  ): Promise<void> {
    spawnEpoch.set(key, (spawnEpoch.get(key) ?? 0) + 1);
    pendingSpawns.delete(key);
    const worker = workers.get(key);
    if (!worker) return;
    worker.intentionalStopReason = stopTag;
    workers.delete(key);
    cleanupWorkerResources(
      worker,
      reason ??
        new AppError('PLUGIN_WORKER_TERMINATED', `插件「${pluginId}」后台进程已终止。`, 503),
    );
    const child = worker.child;
    const stopPromise = (async () => {
      if (child.exitCode === null && child.signalCode === null) {
        await new Promise<void>((resolveExit) => {
          let settled = false;
          let forceExitTimer: ReturnType<typeof setTimeout> | undefined;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (forceExitTimer) clearTimeout(forceExitTimer);
            child.off('exit', finish);
            child.off('error', finish);
            resolveExit();
          };
          child.once('exit', finish);
          child.once('error', finish);
          const timer = setTimeout(
            () => {
              try {
                child.kill('SIGKILL');
              } catch {
                finish();
                return;
              }
              forceExitTimer = setTimeout(finish, 500);
              forceExitTimer.unref?.();
            },
            Math.max(20, timeoutMs),
          );
          timer.unref?.();
          if (worker.isTier2 && child.connected) {
            sendSafe(child, { kind: 'shutdown' });
          } else {
            try {
              child.kill('SIGTERM');
            } catch {
              finish();
            }
          }
        });
      }
    })();
    stoppingWorkers.set(key, stopPromise);
    try {
      await stopPromise;
    } finally {
      if (stoppingWorkers.get(key) === stopPromise) {
        stoppingWorkers.delete(key);
      }
    }
    if (worker.isTier2) {
      emitWorkerStatus({
        pluginId,
        projectId: worker.projectId,
        status: 'stopped',
        reason: stopTag,
      });
    }
  }

  async function gracefulStopPluginWorkers(
    pluginId: string,
    reason?: Error,
    stopTag = 'terminated',
    timeoutMs = gracefulShutdownTimeoutMs,
  ): Promise<void> {
    const prefix = `${pluginId}::`;
    const keys = new Set<string>();
    for (const key of workers.keys()) {
      if (key.startsWith(prefix)) keys.add(key);
    }
    for (const key of pendingSpawns.keys()) {
      if (key.startsWith(prefix)) keys.add(key);
    }
    for (const key of crashStates.keys()) {
      if (key.startsWith(prefix)) crashStates.delete(key);
    }
    await Promise.all(
      [...keys].map((key) => gracefulStopWorkerByKey(key, pluginId, reason, stopTag, timeoutMs)),
    );
  }

  function killPluginWorkers(pluginId: string, reason?: Error, stopTag = 'terminated'): void {
    const prefix = `${pluginId}::`;
    const keys = new Set<string>();
    for (const key of workers.keys()) {
      if (key.startsWith(prefix)) keys.add(key);
    }
    for (const key of pendingSpawns.keys()) {
      if (key.startsWith(prefix)) keys.add(key);
    }
    for (const key of crashStates.keys()) {
      if (key.startsWith(prefix)) crashStates.delete(key);
    }
    for (const key of keys) {
      killWorkerByKey(key, pluginId, reason, stopTag);
    }
  }

  lifecycle.registerTrustedHostKillSwitch(() => {
    const tier2Keys: { key: string; pluginId: string }[] = [];
    for (const [key, worker] of workers.entries()) {
      if (worker.isTier2) tier2Keys.push({ key, pluginId: worker.pluginId });
    }
    for (const [key, pending] of pendingSpawns.entries()) {
      if (pending.isTier2) {
        const sepIdx = key.indexOf('::');
        tier2Keys.push({ key, pluginId: sepIdx >= 0 ? key.slice(0, sepIdx) : key });
      }
    }
    for (const { key, pluginId } of tier2Keys) {
      crashStates.delete(key);
      killWorkerByKey(key, pluginId, undefined, 'kill-switch');
    }
  });

  function ensureTier2Capacity(): void {
    let tier2Count = 0;
    for (const worker of workers.values()) {
      if (worker.isTier2) tier2Count += 1;
    }
    for (const pending of pendingSpawns.values()) {
      if (pending.isTier2) tier2Count += 1;
    }
    if (tier2Count < maxTier2Workers) return;

    let lruVictim: ActiveWorker | undefined;
    for (const worker of workers.values()) {
      if (!worker.isTier2 || isWorkerBusy(worker)) continue;
      if (!lruVictim || worker.lastActiveAt < lruVictim.lastActiveAt) {
        lruVictim = worker;
      }
    }
    if (!lruVictim) {
      throw new AppError(
        'PLUGIN_WORKER_CAPACITY_EXCEEDED',
        `活跃受信宿主插件进程数已达上限（${maxTier2Workers}），请关闭闲置流或稍后重试。`,
        503,
      );
    }
    void gracefulStopWorkerByKey(lruVictim.key, lruVictim.pluginId, undefined, 'lru-evicted');
  }

  async function ensureWorker(pluginId: string, projectId?: string | null): Promise<ActiveWorker> {
    const normalizedProjectId = projectId ?? null;
    const key = workerKey(pluginId, normalizedProjectId);
    const record = lifecycle.getInstalledRecord(pluginId);
    if (!record) {
      throw new AppError('PLUGIN_NOT_FOUND', `未找到外部插件「${pluginId}」。`, 404);
    }
    const engineCompat = checkAtelierEngineCompatibility(
      ATELIER_HOST_VERSION,
      record.manifest.engines?.atelier,
    );
    if (!engineCompat.compatible) {
      throw new AppError(
        'PLUGIN_ENGINE_INCOMPATIBLE',
        engineCompat.reason ?? `插件「${pluginId}」与当前 Atelier 宿主版本不兼容。`,
        422,
      );
    }
    const isTier2 = record.trustLevel === 'trusted-host';
    if (isTier2) {
      const prefs = lifecycle.readPreferences();
      if (!prefs.allowTrustedHostPlugins) {
        throw new AppError(
          'PLUGIN_TRUST_REQUIRED',
          '当前未开启「允许受信宿主扩展（Trusted Host）」总开关。',
          403,
        );
      }
      if (
        !DIGEST_64_HEX.test(record.packageDigest) ||
        record.trustedApprovedDigest !== record.packageDigest
      ) {
        throw new AppError(
          'PLUGIN_TRUST_REQUIRED',
          `插件「${pluginId}」未完成受信宿主摘要审批。`,
          403,
        );
      }
    }
    if (!record.grantedPermissions.includes('backend-worker') || !record.manifest.serverEntry) {
      throw new AppError(
        'PLUGIN_PERMISSION_DENIED',
        `插件「${pluginId}」未声明或未获得 backend-worker 权限。`,
        403,
      );
    }

    const circuit = crashStates.get(key);
    const currentTime = now();
    if (circuit && circuit.cooldownUntil > currentTime) {
      throw new AppError(
        'PLUGIN_WORKER_CIRCUIT_OPEN',
        `插件「${pluginId}」后台进程连续崩溃已触发退避熔断，请约 ${Math.ceil((circuit.cooldownUntil - currentTime) / 1000)} 秒后重试。`,
        503,
      );
    }

    const existing = workers.get(key);
    if (existing && existing.installDir === record.installDir && existing.child.connected) {
      existing.lastActiveAt = currentTime;
      return existing;
    }
    if (existing) {
      killWorkerByKey(key, pluginId, undefined, 'restarting');
    }

    const stopping = stoppingWorkers.get(key);
    if (stopping) {
      await stopping;
    }

    const inflight = pendingSpawns.get(key);
    if (inflight) {
      return inflight.promise;
    }

    if (isTier2) {
      ensureTier2Capacity();
    }

    const expectedEpoch = spawnEpoch.get(key) ?? 0;
    const serverEntry = record.manifest.serverEntry;
    const spawnPromise = (async (): Promise<ActiveWorker> => {
      const realRoot = await realpath(record.installDir);
      const scriptPath = await realpath(join(realRoot, ...serverEntry.split('/')));
      if (scriptPath !== realRoot && !scriptPath.startsWith(`${realRoot}${sep}`)) {
        throw new AppError('PLUGIN_ASSET_FORBIDDEN', 'Worker 入口路径超出插件安装目录。', 403);
      }
      if ((spawnEpoch.get(key) ?? 0) !== expectedEpoch) {
        throw new AppError('PLUGIN_WORKER_TERMINATED', `插件「${pluginId}」后台进程已终止。`, 503);
      }
      if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
        throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
      }

      let pluginDataEnv: Record<string, string> = {};
      if (isTier2 && dataDir && record.grantedPermissions.includes('storage')) {
        const dirs = await ensurePluginDataScopeDir(dataDir, pluginId, normalizedProjectId);
        if ((spawnEpoch.get(key) ?? 0) !== expectedEpoch) {
          throw new AppError(
            'PLUGIN_WORKER_TERMINATED',
            `插件「${pluginId}」后台进程已终止。`,
            503,
          );
        }
        pluginDataEnv = {
          ATELIER_PLUGIN_DATA_DIR: dirs.dataDir,
          ATELIER_PLUGIN_GLOBAL_DATA_DIR: dirs.globalDataDir,
          ATELIER_PLUGIN_DATA_QUOTA_BYTES: String(pluginDataQuotaBytes),
        };
      }

      const sanitizedEnv: NodeJS.ProcessEnv = {
        PATH: process.env.PATH ?? '',
        NODE_ENV: process.env.NODE_ENV ?? 'production',
        ATELIER_PLUGIN_ID: pluginId,
        ...(isTier2
          ? {
              ATELIER_PLUGIN_TRUST_LEVEL: 'trusted-host',
              ATELIER_PROJECT_ID: normalizedProjectId ?? '',
              ...pluginDataEnv,
            }
          : {}),
      };

      const execArgv = isTier2
        ? ['--max-old-space-size=512', '--import', TIER2_WORKER_PRELOAD_DATA_URL]
        : ['--max-old-space-size=256'];

      const child = forkImpl(scriptPath, [], {
        cwd: realRoot,
        env: sanitizedEnv,
        execArgv,
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });

      const startedAt = now();
      const hostCalls = createWorkerHostCallSession({
        pluginId,
        projectId: normalizedProjectId,
        getHostServices: () => boundHostServices,
        sendToWorker: (payload) => void sendSafe(child, payload),
        streamWindowBytes,
      });

      const active: ActiveWorker = {
        key,
        pluginId,
        projectId: normalizedProjectId,
        isTier2,
        installDir: record.installDir,
        child,
        pending: new Map(),
        streams: new Map(),
        hostCalls,
        lastActiveAt: startedAt,
        lastPingAt: startedAt,
        lastPongAt: startedAt,
      };

      active.unregisterLifecycle = lifecycle.registerHooks(pluginId, {
        onDisabled: async (ctx) => {
          if (normalizedProjectId === null) {
            if (!ctx.projectId) {
              crashStates.delete(key);
              await gracefulStopWorkerByKey(key, pluginId, undefined, 'disabled');
            }
            return;
          }
          if (ctx.shouldAffectProject(normalizedProjectId)) {
            crashStates.delete(key);
            await gracefulStopWorkerByKey(key, pluginId, undefined, 'disabled');
          }
        },
      });

      if (isTier2) {
        const tickMs = Math.max(25, Math.min(heartbeatIntervalMs, Math.floor(idleTtlMs / 2)));
        active.monitorTimer = setInterval(() => {
          if (workers.get(key) !== active) return;
          const ts = now();
          if (ts - active.lastPongAt >= heartbeatTimeoutMs) {
            const hbError = new AppError(
              'PLUGIN_WORKER_HEARTBEAT_TIMEOUT',
              `插件「${pluginId}」ExtensionHost 心跳响应超时（${heartbeatTimeoutMs}ms），已强制熔断回收。`,
              504,
            );
            active.intentionalStopReason = 'heartbeat-timeout';
            workers.delete(key);
            cleanupWorkerResources(active, hbError);
            try {
              active.child.kill('SIGKILL');
            } catch {
              /* Already exited. */
            }
            recordUnexpectedCrash(key, pluginId, normalizedProjectId, 'heartbeat-timeout');
            return;
          }
          if (ts - active.lastPingAt >= heartbeatIntervalMs) {
            active.lastPingAt = ts;
            sendSafe(active.child, { kind: 'ping', ts });
          }
          if (!isWorkerBusy(active) && ts - active.lastActiveAt >= idleTtlMs) {
            void gracefulStopWorkerByKey(key, pluginId, undefined, 'idle-ttl');
          }
        }, tickMs);
        active.monitorTimer.unref?.();
      }

      child.on('message', (message) => {
        const ts = now();
        active.lastPongAt = ts;

        if (isWorkerPongMessage(message)) {
          return;
        }

        if (isWorkerRpcResponse(message)) {
          active.lastActiveAt = ts;
          const call = active.pending.get(message.id);
          if (!call) return;
          active.pending.delete(message.id);
          clearTimeout(call.timer);
          if (message.ok) {
            crashStates.delete(key);
            call.resolve(message.result);
          } else {
            call.reject(
              new AppError(
                message.error?.code || 'PLUGIN_WORKER_ERROR',
                message.error?.message || '插件后端 Worker 执行失败。',
                500,
              ),
            );
          }
          return;
        }

        if (!isTier2) return;
        active.lastActiveAt = ts;

        if (isWorkerHostCallMessage(message)) {
          void active.hostCalls.handleCall(message);
          return;
        }

        if (isWorkerStreamOpenedMessage(message)) {
          const stream = active.streams.get(message.streamId);
          stream?.handlers.onOpened?.();
          return;
        }

        if (isWorkerStreamChunkMessage(message)) {
          const stream = active.streams.get(message.streamId);
          if (!stream) return;
          const bytes = measureStreamPayloadBytes(message.data);
          stream.unackedBytes += bytes;
          if (stream.unackedBytes > streamWindowBytes * 4) {
            active.streams.delete(message.streamId);
            sendSafe(active.child, { kind: 'stream.cancel', streamId: message.streamId });
            stream.handlers.onError?.({
              code: 'PLUGIN_STREAM_BACKPRESSURE_EXCEEDED',
              message: '插件流未确认积压超出安全窗口上限，已中止该流。',
            });
            return;
          }
          crashStates.delete(key);
          stream.handlers.onChunk(message.data, bytes);
          return;
        }

        if (isWorkerStreamEndMessage(message)) {
          const stream = active.streams.get(message.streamId);
          if (!stream) return;
          active.streams.delete(message.streamId);
          crashStates.delete(key);
          stream.handlers.onEnd?.(message.result);
          return;
        }

        if (isWorkerStreamErrorMessage(message)) {
          const stream = active.streams.get(message.streamId);
          if (!stream) return;
          active.streams.delete(message.streamId);
          stream.handlers.onError?.({
            code: message.error?.code || 'PLUGIN_STREAM_ERROR',
            message: message.error?.message || '插件流式执行异常。',
          });
          return;
        }

        if (isWorkerBroadcastEventMessage(message)) {
          const listeners = eventSubscribers.get(key);
          if (listeners) {
            for (const listener of [...listeners]) {
              try {
                listener({ event: message.event, payload: message.payload });
              } catch {
                /* Isolate event subscriber errors. */
              }
            }
          }
        }
      });

      child.on('error', (err) => {
        if (workers.get(key) === active) {
          workers.delete(key);
          const message = err instanceof Error && err.message ? err.message : String(err);
          cleanupWorkerResources(
            active,
            new AppError(
              'PLUGIN_WORKER_EXITED',
              `插件「${pluginId}」后台进程异常出错：${message}`,
              502,
            ),
          );
          try {
            active.child.kill('SIGKILL');
          } catch {
            /* Child may already have failed to spawn or exited. */
          }
          if (isTier2 && !active.intentionalStopReason) {
            recordUnexpectedCrash(key, pluginId, normalizedProjectId, `process-error: ${message}`);
          }
        }
      });

      child.on('exit', () => {
        if (workers.get(key) === active) {
          workers.delete(key);
          cleanupWorkerResources(
            active,
            new AppError('PLUGIN_WORKER_EXITED', `插件「${pluginId}」后台进程意外退出。`, 502),
          );
          if (isTier2 && !active.intentionalStopReason) {
            recordUnexpectedCrash(key, pluginId, normalizedProjectId, 'unexpected-exit');
          }
        }
      });

      workers.set(key, active);
      if (isTier2) {
        emitWorkerStatus({
          pluginId,
          projectId: normalizedProjectId,
          status: 'running',
          pid: child.pid ?? null,
        });
      }
      return active;
    })();

    pendingSpawns.set(key, { isTier2, promise: spawnPromise });
    try {
      return await spawnPromise;
    } finally {
      if (pendingSpawns.get(key)?.promise === spawnPromise) {
        pendingSpawns.delete(key);
      }
    }
  }

  async function call(
    pluginId: string,
    method: string,
    params?: unknown,
    callOptions?: {
      projectId?: string | null;
      timeoutMs?: number;
      signal?: AbortSignal;
      expectedDigest?: string;
    },
  ): Promise<unknown> {
    const signal = callOptions?.signal;
    if (signal?.aborted) {
      throw new AppError('RUN_STOPPED', '运行已停止。', 409);
    }
    const normalizedProjectId = callOptions?.projectId ?? null;
    if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }
    const worker = await ensureWorker(pluginId, normalizedProjectId);
    if (signal?.aborted) {
      throw new AppError('RUN_STOPPED', '运行已停止。', 409);
    }
    if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }
    const latestRecord = lifecycle.getInstalledRecord(pluginId);
    if (!latestRecord || !latestRecord.grantedPermissions.includes('backend-worker')) {
      throw new AppError(
        'PLUGIN_PERMISSION_DENIED',
        `插件「${pluginId}」缺少执行后端 Worker 所需的 backend-worker 权限。`,
        403,
      );
    }
    if (callOptions?.expectedDigest && latestRecord.packageDigest !== callOptions.expectedDigest) {
      throw new AppError(
        'PLUGIN_PACKAGE_CHANGED',
        `插件「${pluginId}」包摘要已变更，当前调用已中止。`,
        409,
      );
    }
    const timeoutMs = callOptions?.timeoutMs ?? defaultTimeoutMs;
    const id = randomUUID();
    const startedAt = now();
    try {
      const result = await new Promise((resolve, reject) => {
        const onAbort = () => {
          const entry = worker.pending.get(id);
          if (!entry) return;
          clearTimeout(entry.timer);
          worker.pending.delete(id);
          entry.reject(new AppError('RUN_STOPPED', '运行已停止。', 409));
        };
        const cleanupAbort = () => {
          signal?.removeEventListener('abort', onAbort);
        };
        const timer = setTimeout(() => {
          cleanupAbort();
          if (worker.isTier2) {
            const entry = worker.pending.get(id);
            if (!entry) return;
            worker.pending.delete(id);
            entry.reject(
              new AppError(
                'PLUGIN_WORKER_TIMEOUT',
                `插件「${pluginId}」Worker 调用「${method}」超时（${timeoutMs}ms）。`,
                504,
              ),
            );
            return;
          }
          const timeoutError = new AppError(
            'PLUGIN_WORKER_TIMEOUT',
            `插件「${pluginId}」Worker 调用「${method}」超时（${timeoutMs}ms），已强制终止进程。`,
            504,
          );
          killWorkerByKey(worker.key, pluginId, timeoutError, 'rpc-timeout');
        }, timeoutMs);
        timer.unref?.();

        worker.pending.set(id, {
          resolve: (value) => {
            cleanupAbort();
            resolve(value);
          },
          reject: (error) => {
            cleanupAbort();
            reject(error);
          },
          timer,
        });
        if (signal) {
          signal.addEventListener('abort', onAbort, { once: true });
          if (signal.aborted) {
            onAbort();
            return;
          }
        }
        worker.lastActiveAt = now();
        if (!sendSafe(worker.child, { id, method, params: params ?? null })) {
          cleanupAbort();
          clearTimeout(timer);
          worker.pending.delete(id);
          reject(new AppError('PLUGIN_WORKER_IPC_ERROR', '无法向插件 Worker 发送消息。', 502));
        }
      });
      const finishedAt = now();
      recordRpcDiagnostic(pluginId, finishedAt - startedAt, finishedAt);
      return result;
    } catch (error) {
      const finishedAt = now();
      recordRpcDiagnostic(pluginId, finishedAt - startedAt, finishedAt, error);
      throw error;
    }
  }

  async function openStream(
    pluginId: string,
    request: {
      streamId?: string;
      method: string;
      params?: unknown;
      projectId?: string | null;
    },
    handlers: PluginWorkerStreamHandlers,
  ): Promise<PluginWorkerStreamHandle> {
    const normalizedProjectId = request.projectId ?? null;
    const record = lifecycle.getInstalledRecord(pluginId);
    if (!record) {
      throw new AppError('PLUGIN_NOT_FOUND', `未找到外部插件「${pluginId}」。`, 404);
    }
    if (record.trustLevel !== 'trusted-host') {
      throw new AppError(
        'PLUGIN_TRUST_REQUIRED',
        '多路复用流式通道仅向受信宿主（trusted-host）插件开放。',
        403,
      );
    }
    if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }

    const worker = await ensureWorker(pluginId, normalizedProjectId);
    const streamId = request.streamId?.trim() || `stream-${randomUUID()}`;
    if (worker.streams.has(streamId)) {
      throw new AppError('INVALID_INPUT', `流标识符「${streamId}」已处于打开状态。`, 409);
    }

    const entry: ActiveWorkerStream = {
      streamId,
      unackedBytes: 0,
      handlers,
    };
    worker.streams.set(streamId, entry);
    worker.lastActiveAt = now();

    if (
      !sendSafe(worker.child, {
        kind: 'stream.open',
        streamId,
        method: request.method,
        params: request.params ?? null,
        windowBytes: streamWindowBytes,
      })
    ) {
      worker.streams.delete(streamId);
      throw new AppError('PLUGIN_WORKER_IPC_ERROR', '无法向插件 Worker 发起流连接。', 502);
    }

    return {
      streamId,
      ack(bytes: number) {
        const current = worker.streams.get(streamId);
        if (!current) return;
        const delta = Math.max(0, Math.trunc(bytes));
        if (delta <= 0) return;
        const credited = Math.min(current.unackedBytes, delta);
        current.unackedBytes -= credited;
        worker.lastActiveAt = now();
        if (credited > 0) {
          sendSafe(worker.child, { kind: 'stream.ack', streamId, bytes: credited });
        }
      },
      cancel() {
        if (!worker.streams.delete(streamId)) return;
        worker.lastActiveAt = now();
        sendSafe(worker.child, { kind: 'stream.cancel', streamId });
      },
    };
  }

  return {
    call,
    openStream,
    subscribeWorkerEvents(pluginId, projectId, listener) {
      const key = workerKey(pluginId, projectId);
      let bucket = eventSubscribers.get(key);
      if (!bucket) {
        bucket = new Set();
        eventSubscribers.set(key, bucket);
      }
      bucket.add(listener);
      return () => {
        bucket?.delete(listener);
        if (bucket && bucket.size === 0 && eventSubscribers.get(key) === bucket) {
          eventSubscribers.delete(key);
        }
      };
    },
    bindHostServices(hostServices) {
      boundHostServices = hostServices;
    },
    issueWsTicket: (pluginId, input) => ticketManager.issue(pluginId, input),
    consumeWsTicket: (token, expectedPluginId, origin) =>
      ticketManager.consume(token, expectedPluginId, origin),
    resetCircuit(pluginId, projectId) {
      if (projectId !== undefined) {
        crashStates.delete(workerKey(pluginId, projectId));
        return;
      }
      const prefix = `${pluginId}::`;
      for (const key of [...crashStates.keys()]) {
        if (key.startsWith(prefix)) crashStates.delete(key);
      }
    },
    activeWorkerCount(filter) {
      let count = 0;
      for (const worker of workers.values()) {
        if (!filter?.tier2Only || worker.isTier2) count += 1;
      }
      return count;
    },
    terminate: (pluginId) => killPluginWorkers(pluginId),
    terminateAndWait: (pluginId, timeoutMs) =>
      gracefulStopPluginWorkers(pluginId, undefined, 'terminated', timeoutMs),
    terminateAll: () => {
      ticketManager.clear();
      crashStates.clear();
      diagnosticsByPlugin.clear();
      const keys = new Set([...workers.keys(), ...pendingSpawns.keys()]);
      for (const key of keys) {
        const sepIdx = key.indexOf('::');
        const pluginId = sepIdx >= 0 ? key.slice(0, sepIdx) : key;
        killWorkerByKey(key, pluginId, undefined, 'shutdown');
      }
    },
    isRunning: (pluginId) => {
      for (const worker of workers.values()) {
        if (worker.pluginId === pluginId) return true;
      }
      return false;
    },
    getDiagnostics: () => {
      const currentTs = now();
      const activeCountByPlugin = new Map<string, number>();
      for (const worker of workers.values()) {
        activeCountByPlugin.set(
          worker.pluginId,
          (activeCountByPlugin.get(worker.pluginId) ?? 0) + 1,
        );
      }
      const crashSummaryByPlugin = new Map<
        string,
        { maxConsecutiveCrashes: number; maxCooldownUntil: number | null }
      >();
      for (const [key, state] of [...crashStates.entries()]) {
        const sepIdx = key.indexOf('::');
        if (sepIdx <= 0) continue;
        const pluginId = key.slice(0, sepIdx);
        if (
          state.cooldownUntil <= currentTs &&
          !lifecycle.getInstalledRecord(pluginId) &&
          !activeCountByPlugin.has(pluginId)
        ) {
          crashStates.delete(key);
          continue;
        }
        const existing = crashSummaryByPlugin.get(pluginId) ?? {
          maxConsecutiveCrashes: 0,
          maxCooldownUntil: null,
        };
        if (state.consecutiveCrashes > existing.maxConsecutiveCrashes) {
          existing.maxConsecutiveCrashes = state.consecutiveCrashes;
        }
        if (state.cooldownUntil > currentTs) {
          existing.maxCooldownUntil =
            existing.maxCooldownUntil === null
              ? state.cooldownUntil
              : Math.max(existing.maxCooldownUntil, state.cooldownUntil);
        }
        crashSummaryByPlugin.set(pluginId, existing);
      }

      // Prune stale diagnostics for uninstalled plugins with no running workers.
      for (const pluginId of [...diagnosticsByPlugin.keys()]) {
        if (!lifecycle.getInstalledRecord(pluginId) && !activeCountByPlugin.has(pluginId)) {
          diagnosticsByPlugin.delete(pluginId);
        }
      }

      const pluginIds = new Set<string>([
        ...diagnosticsByPlugin.keys(),
        ...activeCountByPlugin.keys(),
        ...crashSummaryByPlugin.keys(),
      ]);

      const items: PluginWorkerDiagnostics[] = [];
      for (const pluginId of [...pluginIds].sort()) {
        const acc = diagnosticsByPlugin.get(pluginId);
        const activeCount = activeCountByPlugin.get(pluginId) ?? 0;
        const crashSummary = crashSummaryByPlugin.get(pluginId);
        items.push({
          pluginId,
          running: activeCount > 0,
          activeWorkerCount: activeCount,
          callCount: acc?.callCount ?? 0,
          errorCount: acc?.errorCount ?? 0,
          p95LatencyMs: acc ? computeLatencyPercentile(acc.latencies, 95) : null,
          crashCount: acc?.crashCount ?? 0,
          consecutiveCrashes: crashSummary?.maxConsecutiveCrashes ?? 0,
          circuitOpenUntil: crashSummary?.maxCooldownUntil ?? null,
          lastError: acc?.lastError ?? null,
          lastCallAt: acc?.lastCallAt ?? null,
        });
      }
      return items;
    },
  };
}
