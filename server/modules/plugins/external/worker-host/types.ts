/**
 * @file 外部插件隔离 Worker 宿主共享类型、状态容器与安全 IPC 发送辅助函数。
 * @implementation 定义 ExternalPluginWorkerHost 对外契约、ActiveWorker 运行时状态结构、熔断器状态与 sendSafe/workerKey 基础原语。
 * @updated 2027-01-01T03:08:55+08:00
 */
import { AppError } from '#shared/errors.js';
import type { ChildProcess, ForkOptions } from 'node:child_process';
import type { PluginWorkerDiagnostics, PluginWsTicketResponse } from '#shared/plugins/index.js';
import type { HostServiceContainer } from '#server/modules/plugins/host-services/index.js';
import type { PluginLifecycleService } from '#server/modules/plugins/types.js';
import type { WorkerHostCallSession } from '../worker-host-calls.js';
import type { ConsumedPluginWsTicket } from '../ws-tickets.js';

// Internal capability: an HTTP payload cannot supply this server-local identity.
export const MCP_WORKER_TOOL_ORIGIN = Symbol('mcp-worker-tool');
export function assertWorkerMethodOrigin(
  lifecycle: PluginLifecycleService,
  pluginId: string,
  method: string,
  origin?: typeof MCP_WORKER_TOOL_ORIGIN,
) {
  if (origin === MCP_WORKER_TOOL_ORIGIN) return;
  if (
    lifecycle
      .getInstalledRecord(pluginId)
      ?.manifest.contributes.workerTools?.some((t) => t.method === method && t.mcpOnly)
  )
    throw new AppError(
      'PLUGIN_MCP_ONLY',
      'This method requires an authorized agent tool invocation.',
      403,
    );
}

/** Revalidate after asynchronous process startup, directly before dispatch or fork. */
export function assertWorkerRevision(
  lifecycle: PluginLifecycleService,
  pluginId: string,
  projectId: string | null,
  expected: { installDir: string; packageDigest: string },
  origin?: typeof MCP_WORKER_TOOL_ORIGIN,
) {
  if (!lifecycle.isEnabled(pluginId, projectId))
    throw new AppError('PLUGIN_DISABLED', '插件已停用。', 403);
  const latest = lifecycle.getInstalledRecord(pluginId);
  if (
    !latest ||
    latest.installDir !== expected.installDir ||
    latest.packageDigest !== expected.packageDigest
  )
    throw new AppError('PLUGIN_PACKAGE_CHANGED', '插件安装版本已变更，请重试。', 409);
  if (
    !latest.manifest.serverEntry ||
    !latest.grantedPermissions.includes('backend-worker') ||
    (origin === MCP_WORKER_TOOL_ORIGIN && !latest.grantedPermissions.includes('mcp-tools'))
  )
    throw new AppError('PLUGIN_PERMISSION_DENIED', '插件 Worker 授权已变更。', 403);
  if (
    latest.trustLevel === 'trusted-host' &&
    (!lifecycle.readPreferences().allowTrustedHostPlugins ||
      latest.trustedApprovedDigest !== latest.packageDigest)
  )
    throw new AppError('PLUGIN_TRUST_REQUIRED', '插件受信宿主授权已变更。', 403);
  return latest;
}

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

export interface PendingWorkerCall {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

export interface ActiveWorkerStream {
  readonly streamId: string;
  unackedBytes: number;
  readonly handlers: PluginWorkerStreamHandlers;
}

export interface CrashCircuitState {
  consecutiveCrashes: number;
  cooldownUntil: number;
}

export interface WorkerDiagnosticsAccumulator {
  callCount: number;
  errorCount: number;
  latencies: number[];
  latencyCursor: number;
  crashCount: number;
  crashReasonRecorded: boolean;
  lastError: string | null;
  lastCallAt: number | null;
}

export interface ActiveWorker {
  readonly key: string;
  readonly pluginId: string;
  readonly projectId: string | null;
  readonly isTier2: boolean;
  readonly installDir: string;
  readonly packageDigest: string;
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
      origin?: typeof MCP_WORKER_TOOL_ORIGIN;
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

export interface WorkerHostRuntimeConfig {
  readonly lifecycle: PluginLifecycleService;
  readonly dataDir?: string;
  readonly pluginDataQuotaBytes: number;
  readonly gracefulShutdownTimeoutMs: number;
  readonly defaultTimeoutMs: number;
  readonly maxTier2Workers: number;
  readonly idleTtlMs: number;
  readonly heartbeatIntervalMs: number;
  readonly heartbeatTimeoutMs: number;
  readonly streamWindowBytes: number;
  readonly maxConsecutiveCrashes: number;
  readonly baseBackoffMs: number;
  readonly maxBackoffMs: number;
  readonly now: () => number;
  readonly forkImpl: (
    modulePath: string,
    args: readonly string[],
    options: ForkOptions,
  ) => ChildProcess;
  readonly emitWorkerStatus: (payload: Record<string, unknown>) => void;
  readonly getHostServices: () => HostServiceContainer | undefined;
}

export interface WorkerHostSharedState {
  readonly workers: Map<string, ActiveWorker>;
  readonly pendingSpawns: Map<
    string,
    { isTier2: boolean; installDir: string; packageDigest: string; promise: Promise<ActiveWorker> }
  >;
  readonly stoppingWorkers: Map<string, Promise<void>>;
  readonly spawnEpoch: Map<string, number>;
  readonly eventSubscribers: Map<
    string,
    Set<(event: { event: string; payload?: unknown }) => void>
  >;
}

export function workerKey(pluginId: string, projectId?: string | null): string {
  return `${pluginId}::${projectId ? `project:${projectId}` : 'global'}`;
}

export function sendSafe(child: ChildProcess, payload: Record<string, unknown>): boolean {
  if (!child.connected) return false;
  try {
    child.send(payload);
    return true;
  } catch {
    return false;
  }
}
