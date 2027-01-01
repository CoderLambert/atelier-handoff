/**
 * @file 外部插件 Worker 进程准入校验、受限孵化与心跳/空闲监控器。
 * @implementation 负责 ensureWorker 的引擎/信任/权限/熔断校验、安装版本与在途孵化校验、受限环境变量构建、fork 孵化、禁用钩子绑定与 Tier 2 心跳/TTL 巡检。
 * @updated 2027-01-01T03:08:55+08:00
 */
import { realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { AppError } from '#shared/errors.js';
import { ATELIER_HOST_VERSION, checkAtelierEngineCompatibility } from '#shared/plugins/index.js';
import { ensurePluginDataScopeDir } from '../plugin-data-paths.js';
import { createWorkerHostCallSession } from '../worker-host-calls.js';
import { TIER2_WORKER_PRELOAD_DATA_URL } from '../worker-protocol.js';
import type { WorkerDiagnosticsTracker } from './diagnostics.js';
import type { WorkerProcessShutdownController } from './process-shutdown.js';
import {
  assertWorkerRevision,
  sendSafe,
  workerKey,
  type ActiveWorker,
  type WorkerHostRuntimeConfig,
  type WorkerHostSharedState,
} from './types.js';

const DIGEST_64_HEX = /^[a-f0-9]{64}$/u;

export function createWorkerProcessSpawner(options: {
  config: WorkerHostRuntimeConfig;
  state: WorkerHostSharedState;
  diagnostics: WorkerDiagnosticsTracker;
  shutdown: WorkerProcessShutdownController;
  attachMessageHandler: (active: ActiveWorker) => void;
}) {
  const { config, state, diagnostics, shutdown, attachMessageHandler } = options;
  const {
    lifecycle,
    dataDir,
    pluginDataQuotaBytes,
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
    if (
      existing &&
      existing.installDir === record.installDir &&
      existing.packageDigest === record.packageDigest &&
      existing.child.connected
    ) {
      existing.lastActiveAt = currentTime;
      return existing;
    }
    if (existing) {
      shutdown.killWorkerByKey(key, pluginId, undefined, 'restarting');
    }

    const stopping = stoppingWorkers.get(key);
    if (stopping) {
      await stopping;
      return ensureWorker(pluginId, normalizedProjectId);
    }

    const inflight = pendingSpawns.get(key);
    if (inflight) {
      if (
        inflight.installDir === record.installDir &&
        inflight.packageDigest === record.packageDigest
      )
        return inflight.promise;
      // Invalidate the old epoch before it can fork or populate the current slot.
      shutdown.killWorkerByKey(key, pluginId, undefined, 'restarting');
    }

    if (isTier2) {
      shutdown.ensureTier2Capacity();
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

      assertWorkerRevision(lifecycle, pluginId, normalizedProjectId, record);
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
        packageDigest: record.packageDigest,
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
              await shutdown.gracefulStopWorkerByKey(key, pluginId, undefined, 'disabled');
            }
            return;
          }
          if (ctx.shouldAffectProject(normalizedProjectId)) {
            diagnostics.deleteCrashState(key);
            await shutdown.gracefulStopWorkerByKey(key, pluginId, undefined, 'disabled');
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
            shutdown.cleanupWorkerResources(active, hbError);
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
          if (!shutdown.isWorkerBusy(active) && ts - active.lastActiveAt >= idleTtlMs) {
            void shutdown.gracefulStopWorkerByKey(key, pluginId, undefined, 'idle-ttl');
          }
        }, tickMs);
        active.monitorTimer.unref?.();
      }

      attachMessageHandler(active);

      child.on('error', (err) => {
        if (workers.get(key) === active) {
          workers.delete(key);
          const message = err instanceof Error && err.message ? err.message : String(err);
          shutdown.cleanupWorkerResources(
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
          shutdown.cleanupWorkerResources(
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

    pendingSpawns.set(key, {
      isTier2,
      installDir: record.installDir,
      packageDigest: record.packageDigest,
      promise: spawnPromise,
    });
    try {
      return await spawnPromise;
    } finally {
      if (pendingSpawns.get(key)?.promise === spawnPromise) {
        pendingSpawns.delete(key);
      }
    }
  }

  return { ensureWorker };
}
