/**
 * @file 提供插件 Worker 进程与宿主间双向 host-call IPC、事件广播、超时清理与 SSRF 校验底座。
 * @implementation 承载原 shared/plugins/worker-sdk/host-bridge.ts 的 Node process IPC 实现（支持 ATELIER_WORKER_HOST_CALL_TIMEOUT_MS 覆盖、HOST_CALL_TIMEOUT/IPC_DISCONNECTED 错误码、unref 定时器与断连自动清理），并透传纯类型与 SSRF 原语作为 @atelier/plugin-sdk/worker 入口。
 * @updated 2026-12-26T06:08:00-06:00
 */
import type {
  CreateWorkerHostBridgeOptions,
  HostBridgeError,
  HostCallResultMessage,
  WorkerHostBridge,
} from '#shared/plugins/worker-sdk/bridge-types.js';

export type {
  CreateWorkerHostBridgeOptions,
  HostBridgeError,
  HostCallResultMessage,
  WorkerHostBridge,
};

export {
  isBlockedIpAddress,
  isIpLiteralHost,
  validateRequestUrlSafety,
  validateWebSocketUrlSafety,
  type UrlSafetyResult,
} from '#shared/plugins/worker-sdk/ssrf.js';

const DEFAULT_HOST_CALL_TIMEOUT_MS = 15_000;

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

export function normalizeHostCallResult(
  msg: Record<string, unknown>,
): HostCallResultMessage | null {
  if (typeof msg.id !== 'string') return null;
  const rawError =
    msg.error !== null && typeof msg.error === 'object' && !Array.isArray(msg.error)
      ? (msg.error as Record<string, unknown>)
      : null;
  const error: HostCallResultMessage['error'] = rawError
    ? {
        ...(typeof rawError.code === 'string' ? { code: rawError.code } : {}),
        ...(typeof rawError.message === 'string' ? { message: rawError.message } : {}),
      }
    : undefined;
  return {
    id: msg.id,
    ok: Boolean(msg.ok),
    result: msg.result,
    ...(error ? { error } : {}),
  };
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
