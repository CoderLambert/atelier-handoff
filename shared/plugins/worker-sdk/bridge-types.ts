/**
 * @file 定义插件 Worker 宿主通信桥接的纯跨端类型契约。
 * @implementation 零 Node/宿主运行时依赖，供 shared/plugins/worker-sdk 与 server/infra/plugins/worker-host-bridge 共享。
 * @updated 2026-12-26T06:08:00-06:00
 */

export interface HostCallResultMessage {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code?: string; message?: string };
}

export interface HostBridgeError extends Error {
  code?: string;
}

export interface WorkerHostBridge {
  hostCall<T = unknown>(
    service: string,
    method: string,
    params?: Record<string, unknown>,
    timeoutMsOverride?: number,
  ): Promise<T>;
  emitEvent(event: string, payload?: unknown): void;
  handleHostResult(msg: HostCallResultMessage): void;
  dispose(reason?: string): void;
}

export interface CreateWorkerHostBridgeOptions {
  idPrefix?: string;
  timeoutMs?: number;
  respectEnvTimeout?: boolean;
  send?: (msg: unknown) => void;
  /** Automatically dispose pending calls on `process.on('disconnect')` when using default IPC. Defaults to true. */
  autoDisposeOnDisconnect?: boolean;
}
