/**
 * @file 外部插件 Worker 进程生命周期管理、并发容量 LRU 淘汰、心跳探活与优雅停机。
 * @implementation 负责 Tier 1 / Tier 2 进程准入校验、受限环境变量构建、fork 孵化、空闲 TTL 与心跳监控、Kill Switch 以及优雅/强制销毁回收。
 * @updated 2026-12-26T00:24:00-08:00
 */
import { realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { AppError } from '#shared/errors.js';
import { ATELIER_HOST_VERSION, checkAtelierEngineCompatibility } from '#shared/plugins/index.js';
import { ensurePluginDataScopeDir } from '../plugin-data-paths.js';
import { createWorkerHostCallSession } from '../worker-host-calls.js';
import { TIER2_WORKER_PRELOAD_DATA_URL } from '../worker-protocol.js';
import type { WorkerDiagnosticsTracker } from './diagnostics.js';
import {
  sendSafe,
  workerKey,
  type ActiveWorker,
  type WorkerHostRuntimeConfig,
  type WorkerHostSharedState,
} from './types.js';

const DIGEST_64_HEX = /^[a-f0-9]{64}$/u;

export interface WorkerProcessManager {
  ensureWorker(pluginId: string, projectId?: string | null): Promise<ActiveWorker>;
  killWorkerByKey(key: string, pluginId: string, reason?: Error, stopTag?: string): void;
  killPluginWorkers(pluginId: string, reason?: Error, stopTag?: string): void;
  gracefulStopPluginWorkers(
    pluginId: string,
    reason?: Error,
    stopTag?: string,
    timeoutMs?: number,
  ): Promise<void>;
  terminateAllWorkers(): void;
}

export interface CreateWorkerProcessManagerOptions {
  config: WorkerHostRuntimeConfig;
  state: WorkerHostSharedState;
  diagnostics: WorkerDiagnosticsTracker;
  attachMessageHandler: (active: ActiveWorker) => void;
}

export function createWorkerProcessManager(
  options: CreateWorkerProcessManagerOptions,
): WorkerProcessManager {
  const { config, state, diagnostics, attachMessageHandler } = options;
  const {
    lifecycle,
    dataDir,
    pluginDataQuotaBytes,
    gracefulShutdownTimeoutMs,
    maxTier2Workers,
    idleTtlMs,
    heartbeatIntervalMs,
    heartbeatTimeoutMs,
    streamWindowBytes,
    now,
    forkImpl,
    emitWorkerStatus,
    getHostServices,
  } = config;
  const { workers, pendingSpawns, stoppingWorkers, spawnEpoch } = state;

  function isWorkerBusy(worker: ActiveWorker): boolean {
    if (worker.pending.size > 0 || worker.streams.size > 0) return true;
    if (worker.hostCalls.hasActiveResources()) return true;
    const hostServices = getHostServices();
    if (
      worker.projectId &&
      hostServices?.hasActivePluginTerminals(worker.pluginId, worker.projectId)
    ) {
      return true;
    }
    return false;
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
    diagnostics.deletePluginCrashStates(pluginId);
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
    diagnostics.deletePluginCrashStates(pluginId);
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
      diagnostics.deleteCrashState(key);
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

    const circuit = diagnostics.getCrashState(key);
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
        getHostServices,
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
              diagnostics.deleteCrashState(key);
              await gracefulStopWorkerByKey(key, pluginId, undefined, 'disabled');
            }
            return;
          }
          if (ctx.shouldAffectProject(normalizedProjectId)) {
            diagnostics.deleteCrashState(key);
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
            diagnostics.recordUnexpectedCrash(
              key,
              pluginId,
              normalizedProjectId,
              'heartbeat-timeout',
            );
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

      attachMessageHandler(active);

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
            diagnostics.recordUnexpectedCrash(
              key,
              pluginId,
              normalizedProjectId,
              `process-error: ${message}`,
            );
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
            diagnostics.recordUnexpectedCrash(
              key,
              pluginId,
              normalizedProjectId,
              'unexpected-exit',
            );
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

  return {
    ensureWorker,
    killWorkerByKey,
    killPluginWorkers,
    gracefulStopPluginWorkers,
    terminateAllWorkers() {
      const keys = new Set([...workers.keys(), ...pendingSpawns.keys()]);
      for (const key of keys) {
        const sepIdx = key.indexOf('::');
        const pluginId = sepIdx >= 0 ? key.slice(0, sepIdx) : key;
        killWorkerByKey(key, pluginId, undefined, 'shutdown');
      }
    },
  };
}
