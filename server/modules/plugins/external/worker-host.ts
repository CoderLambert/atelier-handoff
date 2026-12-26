/**
 * @file 外部插件隔离后端 Worker 与 Tier 2 流式 Extension Host 进程宿主装配入口。
 * @implementation 装配 worker-host/{types,diagnostics,ipc-router,process-shutdown,process-spawner,rpc-client,stream-channel} 与 WS 单次票据管理，保持对外 ExternalPluginWorkerHost 接口与导出签名 100% 兼容。
 * @updated 2026-12-26T00:46:00-08:00
 */
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { PLUGIN_STREAM_WINDOW_BYTES } from '#shared/plugins/index.js';
import type { HostServiceContainer } from '../host-services/index.js';
import { DEFAULT_PLUGIN_DATA_QUOTA_BYTES } from './plugin-data-paths.js';
import { createWorkerDiagnosticsTracker } from './worker-host/diagnostics.js';
import { createWorkerIpcRouter } from './worker-host/ipc-router.js';
import { createWorkerProcessShutdownController } from './worker-host/process-shutdown.js';
import { createWorkerProcessSpawner } from './worker-host/process-spawner.js';
import { createWorkerRpcClient } from './worker-host/rpc-client.js';
import { createWorkerStreamChannel } from './worker-host/stream-channel.js';
import type {
  CreateExternalPluginWorkerHostOptions,
  ExternalPluginWorkerHost,
  WorkerHostRuntimeConfig,
  WorkerHostSharedState,
} from './worker-host/types.js';
import { createPluginWsTicketManager } from './ws-tickets.js';

export type {
  CreateExternalPluginWorkerHostOptions,
  ExternalPluginWorkerHost,
  PluginWorkerStreamHandle,
  PluginWorkerStreamHandlers,
} from './worker-host/types.js';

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

  function emitWorkerStatus(payload: Record<string, unknown>): void {
    emitEvent?.(`plugin-worker-${randomUUID()}`, '', 'plugins.worker.status', payload);
  }

  const config: WorkerHostRuntimeConfig = {
    lifecycle,
    dataDir,
    pluginDataQuotaBytes,
    gracefulShutdownTimeoutMs,
    defaultTimeoutMs,
    maxTier2Workers,
    idleTtlMs,
    heartbeatIntervalMs,
    heartbeatTimeoutMs,
    streamWindowBytes,
    maxConsecutiveCrashes,
    baseBackoffMs,
    maxBackoffMs,
    now,
    forkImpl,
    emitWorkerStatus,
    getHostServices: () => boundHostServices,
  };

  const state: WorkerHostSharedState = {
    workers: new Map(),
    pendingSpawns: new Map(),
    stoppingWorkers: new Map(),
    spawnEpoch: new Map(),
    eventSubscribers: new Map(),
  };

  const ticketManager = createPluginWsTicketManager({
    lifecycle,
    ttlMs: ticketTtlMs,
    now,
  });

  const diagnostics = createWorkerDiagnosticsTracker({
    lifecycle,
    maxConsecutiveCrashes,
    baseBackoffMs,
    maxBackoffMs,
    now,
    emitWorkerStatus,
  });

  const ipcRouter = createWorkerIpcRouter({ config, state, diagnostics });
  const shutdown = createWorkerProcessShutdownController({ config, state, diagnostics });
  const spawner = createWorkerProcessSpawner({
    config,
    state,
    diagnostics,
    shutdown,
    attachMessageHandler: ipcRouter.attachMessageHandler,
  });
  const rpcClient = createWorkerRpcClient({
    config,
    diagnostics,
    ensureWorker: spawner.ensureWorker,
    killWorkerByKey: shutdown.killWorkerByKey,
  });
  const streamChannel = createWorkerStreamChannel({
    config,
    ensureWorker: spawner.ensureWorker,
  });

  return {
    call: rpcClient.call,
    openStream: streamChannel.openStream,
    subscribeWorkerEvents: ipcRouter.subscribeWorkerEvents,
    bindHostServices(hostServices) {
      boundHostServices = hostServices;
    },
    issueWsTicket: (pluginId, input) => ticketManager.issue(pluginId, input),
    consumeWsTicket: (token, expectedPluginId, origin) =>
      ticketManager.consume(token, expectedPluginId, origin),
    resetCircuit: (pluginId, projectId) => diagnostics.resetCircuit(pluginId, projectId),
    activeWorkerCount(filter) {
      let count = 0;
      for (const worker of state.workers.values()) {
        if (!filter?.tier2Only || worker.isTier2) count += 1;
      }
      return count;
    },
    terminate: (pluginId) => shutdown.killPluginWorkers(pluginId),
    terminateAndWait: (pluginId, timeoutMs) =>
      shutdown.gracefulStopPluginWorkers(pluginId, undefined, 'terminated', timeoutMs),
    terminateAll: () => {
      ticketManager.clear();
      diagnostics.clearAll();
      shutdown.terminateAllWorkers();
    },
    isRunning: (pluginId) => {
      for (const worker of state.workers.values()) {
        if (worker.pluginId === pluginId) return true;
      }
      return false;
    },
    getDiagnostics: () => diagnostics.getDiagnostics(state.workers),
  };
}
