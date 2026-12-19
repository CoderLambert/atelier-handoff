/**
 * @file 定义外部插件 Worker 与 Tier 2 流式 Extension Host 的进程间通信（IPC）消息守卫与预加载探针。
 * @implementation 兼容 Tier 1 请求-响应消息，扩展 Tier 2 双向 host-call、stream.* Credit 流控与自动事件循环 ping/pong 探针，并提供流载荷字节计量。
 * @updated 2026-12-17T23:20:00+08:00
 */

export interface WorkerRpcResponseMessage {
  readonly id: string;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: { readonly code?: string; readonly message?: string };
}

export interface WorkerPongMessage {
  readonly kind: 'pong';
  readonly ts?: number;
}

export interface WorkerHostCallMessage {
  readonly kind: 'host-call';
  readonly id: string;
  readonly service: string;
  readonly method: string;
  readonly params?: unknown;
}

export interface WorkerStreamOpenedMessage {
  readonly kind: 'stream.opened';
  readonly streamId: string;
}

export interface WorkerStreamChunkMessage {
  readonly kind: 'stream.chunk';
  readonly streamId: string;
  readonly data: unknown;
}

export interface WorkerStreamEndMessage {
  readonly kind: 'stream.end';
  readonly streamId: string;
  readonly result?: unknown;
}

export interface WorkerStreamErrorMessage {
  readonly kind: 'stream.error';
  readonly streamId: string;
  readonly error?: { readonly code?: string; readonly message?: string };
}

export interface WorkerBroadcastEventMessage {
  readonly kind: 'worker.event';
  readonly event: string;
  readonly payload?: unknown;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isWorkerRpcResponse(value: unknown): value is WorkerRpcResponseMessage {
  return (
    isObjectRecord(value) &&
    value.kind === undefined &&
    typeof value.id === 'string' &&
    typeof value.ok === 'boolean'
  );
}

export function isWorkerPongMessage(value: unknown): value is WorkerPongMessage {
  return isObjectRecord(value) && value.kind === 'pong';
}

export function isWorkerHostCallMessage(value: unknown): value is WorkerHostCallMessage {
  return (
    isObjectRecord(value) &&
    value.kind === 'host-call' &&
    typeof value.id === 'string' &&
    typeof value.service === 'string' &&
    typeof value.method === 'string'
  );
}

export function isWorkerStreamOpenedMessage(value: unknown): value is WorkerStreamOpenedMessage {
  return (
    isObjectRecord(value) && value.kind === 'stream.opened' && typeof value.streamId === 'string'
  );
}

export function isWorkerStreamChunkMessage(value: unknown): value is WorkerStreamChunkMessage {
  return (
    isObjectRecord(value) && value.kind === 'stream.chunk' && typeof value.streamId === 'string'
  );
}

export function isWorkerStreamEndMessage(value: unknown): value is WorkerStreamEndMessage {
  return isObjectRecord(value) && value.kind === 'stream.end' && typeof value.streamId === 'string';
}

export function isWorkerStreamErrorMessage(value: unknown): value is WorkerStreamErrorMessage {
  return (
    isObjectRecord(value) && value.kind === 'stream.error' && typeof value.streamId === 'string'
  );
}

export function isWorkerBroadcastEventMessage(
  value: unknown,
): value is WorkerBroadcastEventMessage {
  return (
    isObjectRecord(value) &&
    value.kind === 'worker.event' &&
    typeof value.event === 'string' &&
    value.event.length > 0 &&
    value.event.length <= 128
  );
}

export function measureStreamPayloadBytes(data: unknown): number {
  if (typeof data === 'string') {
    return Math.max(1, Buffer.byteLength(data, 'utf8'));
  }
  if (Buffer.isBuffer(data)) {
    return Math.max(1, data.byteLength);
  }
  try {
    return Math.max(1, Buffer.byteLength(JSON.stringify(data ?? null), 'utf8'));
  } catch {
    return 64;
  }
}

/**
 * Lightweight preload injected into Tier 2 ExtensionHost child processes via `--import`.
 * Automatically responds to `{ kind: 'ping' }` while the child's JS event loop is responsive,
 * and exposes `globalThis.__ATELIER_WORKER_HOST__` helper for ergonomic `callHost` & credit-windowed streaming.
 */
const TIER2_PRELOAD_SCRIPT = `
const pendingHostCalls = new Map();
const hostEventListeners = new Set();
const hostStreamListeners = new Set();
const shutdownListeners = new Set();
let shuttingDown = false;
const streamWaiters = new Map();
const bufferedMessages = [];
const MAX_BUFFERED_COLD_START_MESSAGES = 256;
let hasPluginMessageListener = false;

const preloadMessageListener = (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.kind === 'shutdown') {
    if (shuttingDown) return;
    shuttingDown = true;
    Promise.allSettled([...shutdownListeners].map((fn) => Promise.resolve().then(() => fn())))
      .finally(() => { process.exit(0); });
    return;
  }
  if (msg.kind === 'ping') {
    if (typeof process.send === 'function') {
      try { process.send({ kind: 'pong', ts: msg.ts }); } catch {}
    }
    return;
  }
  if (msg.kind === 'host-result' && typeof msg.id === 'string') {
    const entry = pendingHostCalls.get(msg.id);
    if (!entry) return;
    pendingHostCalls.delete(msg.id);
    if (msg.ok) entry.resolve(msg.result);
    else {
      const err = new Error(msg.error?.message || 'Host call failed');
      err.code = msg.error?.code || 'HOST_CALL_ERROR';
      entry.reject(err);
    }
    return;
  }
  if (msg.kind === 'host-event') {
    for (const fn of [...hostEventListeners]) { try { fn(msg); } catch {} }
    return;
  }
  if (msg.kind === 'host-stream.chunk' || msg.kind === 'host-stream.end') {
    for (const fn of [...hostStreamListeners]) { try { fn(msg); } catch {} }
    return;
  }
  if (msg.kind === 'stream.ack' && typeof msg.streamId === 'string') {
    const state = streamWaiters.get(msg.streamId);
    if (state) {
      state.inFlight = Math.max(0, state.inFlight - (Number(msg.bytes) || 0));
      if (state.inFlight < state.windowBytes) {
        const waiters = state.waiters.splice(0);
        for (const resume of waiters) resume();
      }
    }
    if (!hasPluginMessageListener && bufferedMessages.length < MAX_BUFFERED_COLD_START_MESSAGES) {
      bufferedMessages.push(msg);
    }
    return;
  }
  if (msg.kind === 'stream.cancel' && typeof msg.streamId === 'string') {
    const state = streamWaiters.get(msg.streamId);
    if (state) {
      state.cancelled = true;
      streamWaiters.delete(msg.streamId);
      const waiters = state.waiters.splice(0);
      for (const resume of waiters) resume();
    }
    if (!hasPluginMessageListener && bufferedMessages.length < MAX_BUFFERED_COLD_START_MESSAGES) {
      bufferedMessages.push(msg);
    }
    return;
  }
  if (!hasPluginMessageListener && bufferedMessages.length < MAX_BUFFERED_COLD_START_MESSAGES) {
    bufferedMessages.push(msg);
  }
};

process.on('newListener', (event, listener) => {
  if (event !== 'message' || listener === preloadMessageListener || hasPluginMessageListener) return;
  hasPluginMessageListener = true;
  if (bufferedMessages.length > 0) {
    const queued = bufferedMessages.splice(0);
    queueMicrotask(() => {
      for (const item of queued) {
        try { listener(item); } catch {}
      }
    });
  }
});

process.on('message', preloadMessageListener);

let hostCallSeq = 0;
Object.defineProperty(globalThis, '__ATELIER_WORKER_HOST__', {
  value: Object.freeze({
    callHost(service, method, params) {
      return new Promise((resolve, reject) => {
        if (typeof process.send !== 'function') {
          reject(new Error('IPC channel unavailable'));
          return;
        }
        const id = 'hc-' + (++hostCallSeq);
        pendingHostCalls.set(id, { resolve, reject });
        process.send({ kind: 'host-call', id, service, method, params: params ?? {} });
      });
    },
    onHostEvent(listener) {
      hostEventListeners.add(listener);
      return () => hostEventListeners.delete(listener);
    },
    onHostStream(listener) {
      hostStreamListeners.add(listener);
      return () => hostStreamListeners.delete(listener);
    },
    onShutdown(listener) {
      shutdownListeners.add(listener);
      return () => shutdownListeners.delete(listener);
    },
    createStreamWriter(streamId, windowBytes = 262144) {
      const state = { inFlight: 0, windowBytes, cancelled: false, waiters: [] };
      streamWaiters.set(streamId, state);
      return Object.freeze({
        get cancelled() { return state.cancelled; },
        async write(data) {
          if (state.cancelled) return false;
          const raw = typeof data === 'string' ? data : JSON.stringify(data ?? null);
          const bytes = Math.max(1, Buffer.byteLength(raw, 'utf8'));
          while (!state.cancelled && state.inFlight >= state.windowBytes) {
            await new Promise((resolve) => state.waiters.push(resolve));
          }
          if (state.cancelled) return false;
          state.inFlight += bytes;
          process.send({ kind: 'stream.chunk', streamId, data });
          return true;
        },
        end(result) {
          streamWaiters.delete(streamId);
          if (!state.cancelled) process.send({ kind: 'stream.end', streamId, result });
        },
        error(code, message) {
          streamWaiters.delete(streamId);
          if (!state.cancelled) process.send({ kind: 'stream.error', streamId, error: { code, message } });
        },
      });
    },
  }),
  writable: false,
  configurable: false,
});
`;

export const TIER2_WORKER_PRELOAD_DATA_URL = `data:text/javascript,${encodeURIComponent(TIER2_PRELOAD_SCRIPT)}`;
