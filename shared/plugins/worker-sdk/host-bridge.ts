/**
 * @file 提供插件 Worker 进程与宿主间双向 host-call IPC、事件广播与超时清理底座。
 * @implementation 为所有 Tier 2 ExtensionHost Worker 提供统一的有界超时 hostCall（支持 ATELIER_WORKER_HOST_CALL_TIMEOUT_MS 覆盖、HOST_CALL_TIMEOUT/IPC_DISCONNECTED 错误码与 unref 定时器）、IPC 断开清理与 worker.event 发送原语，消除各示例插件重复实现。
 * @updated 2026-12-26T03:38:00-06:00
 */

const DEFAULT_HOST_CALL_TIMEOUT_MS = 15_000;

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

interface PendingHostCall {
  resolve: (value: unknown) => void;
  reject: (err: HostBridgeError) => void;
  timer: ReturnType<typeof setTimeout>;
}

function resolveDefaultTimeout(options?: CreateWorkerHostBridgeOptions): number {
  if (options?.respectEnvTimeout) {
    const envVal = Number(process.env.ATELIER_WORKER_HOST_CALL_TIMEOUT_MS);
    if (Number.isFinite(envVal) && envVal >= 50 && envVal <= 300_000) {
      return Math.trunc(envVal);
    }
  }
  return Math.max(10, Math.trunc(options?.timeoutMs ?? DEFAULT_HOST_CALL_TIMEOUT_MS));
}

function createCodedError(message: string, code?: string): HostBridgeError {
  const err: HostBridgeError = new Error(message);
  if (code) err.code = code;
  return err;
}

export function createWorkerHostBridge(options?: CreateWorkerHostBridgeOptions): WorkerHostBridge {
  const pending = new Map<string, PendingHostCall>();
  const prefix = options?.idPrefix?.trim() || 'plugin-hc';
  const defaultTimeoutMs = resolveDefaultTimeout(options);
  let seq = 0;
  let disposed = false;
  let detachDisconnect: (() => void) | null = null;

  const sendMessage = (msg: unknown): boolean => {
    if (options?.send) {
      options.send(msg);
      return true;
    }
    if (typeof process.send === 'function') {
      process.send(msg);
      return true;
    }
    return false;
  };

  const bridge: WorkerHostBridge = {
    hostCall<T = unknown>(
      service: string,
      method: string,
      params: Record<string, unknown> = {},
      timeoutMsOverride?: number,
    ): Promise<T> {
      if (disposed) {
        return Promise.reject(createCodedError('Host bridge is disposed.', 'IPC_DISCONNECTED'));
      }
      const timeoutMs =
        typeof timeoutMsOverride === 'number' && Number.isFinite(timeoutMsOverride)
          ? Math.max(10, Math.trunc(timeoutMsOverride))
          : defaultTimeoutMs;
      const id = `${prefix}-${++seq}`;
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          const entry = pending.get(id);
          if (!entry) return;
          pending.delete(id);
          entry.reject(
            createCodedError(
              `Host call "${service}.${method}" timed out after ${timeoutMs}ms.`,
              'HOST_CALL_TIMEOUT',
            ),
          );
        }, timeoutMs);
        timer.unref?.();

        pending.set(id, {
          resolve: (value) => resolve(value as T),
          reject,
          timer,
        });

        try {
          const sent = sendMessage({ kind: 'host-call', id, service, method, params });
          if (!sent) {
            clearTimeout(timer);
            pending.delete(id);
            reject(
              createCodedError(
                `Host IPC channel is unavailable for "${service}.${method}".`,
                'IPC_DISCONNECTED',
              ),
            );
          }
        } catch (err) {
          clearTimeout(timer);
          pending.delete(id);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    },

    emitEvent(event: string, payload?: unknown): void {
      if (disposed) return;
      sendMessage({ kind: 'worker.event', event, payload });
    },

    handleHostResult(msg: HostCallResultMessage): void {
      const entry = pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(createCodedError(msg.error?.message || 'Host service error', msg.error?.code));
      }
    },

    dispose(reason = 'Host bridge disconnected.'): void {
      disposed = true;
      if (detachDisconnect) {
        detachDisconnect();
        detachDisconnect = null;
      }
      const err = createCodedError(reason, 'IPC_DISCONNECTED');
      for (const [id, entry] of Array.from(pending.entries())) {
        clearTimeout(entry.timer);
        pending.delete(id);
        entry.reject(err);
      }
    },
  };

  const shouldAutoDispose = options?.autoDisposeOnDisconnect ?? !options?.send;
  if (shouldAutoDispose && typeof process !== 'undefined' && typeof process.on === 'function') {
    const onDisconnect = () => {
      bridge.dispose('Worker IPC channel disconnected.');
    };
    process.on('disconnect', onDisconnect);
    detachDisconnect = () => {
      if (typeof process.off === 'function') {
        process.off('disconnect', onDisconnect);
      } else if (typeof process.removeListener === 'function') {
        process.removeListener('disconnect', onDisconnect);
      }
    };
  }

  return bridge;
}
