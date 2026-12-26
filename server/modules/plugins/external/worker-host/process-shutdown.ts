/**
 * @file 外部插件 Worker 优雅停机、强制回收、LRU 容量淘汰与 Kill Switch 管理器。
 * @implementation 负责活跃状态判断、资源清理、SIGTERM/shutdown 优雅退出与 SIGKILL 兜底、Tier 2 并发上限 LRU 淘汰及受信宿主全局熔断注册。
 * @updated 2026-12-26T00:46:00-08:00
 */
import { AppError } from '#shared/errors.js';
import type { WorkerDiagnosticsTracker } from './diagnostics.js';
import {
  sendSafe,
  type ActiveWorker,
  type WorkerHostRuntimeConfig,
  type WorkerHostSharedState,
} from './types.js';

export interface WorkerProcessShutdownController {
  isWorkerBusy(worker: ActiveWorker): boolean;
  cleanupWorkerResources(worker: ActiveWorker, error: Error): void;
  killWorkerByKey(key: string, pluginId: string, reason?: Error, stopTag?: string): void;
  gracefulStopWorkerByKey(
    key: string,
    pluginId: string,
    reason?: Error,
    stopTag?: string,
    timeoutMs?: number,
  ): Promise<void>;
  killPluginWorkers(pluginId: string, reason?: Error, stopTag?: string): void;
  gracefulStopPluginWorkers(
    pluginId: string,
    reason?: Error,
    stopTag?: string,
    timeoutMs?: number,
  ): Promise<void>;
  ensureTier2Capacity(): void;
  terminateAllWorkers(): void;
}

export function createWorkerProcessShutdownController(options: {
  config: WorkerHostRuntimeConfig;
  state: WorkerHostSharedState;
  diagnostics: WorkerDiagnosticsTracker;
}): WorkerProcessShutdownController {
  const { config, state, diagnostics } = options;
  const {
    lifecycle,
    gracefulShutdownTimeoutMs,
    maxTier2Workers,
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

  return {
    isWorkerBusy,
    cleanupWorkerResources,
    killWorkerByKey,
    gracefulStopWorkerByKey,
    killPluginWorkers,
    gracefulStopPluginWorkers,
    ensureTier2Capacity,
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
