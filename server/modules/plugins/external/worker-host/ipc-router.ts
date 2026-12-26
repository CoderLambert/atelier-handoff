/**
 * @file 外部插件 Worker IPC 上行消息路由与事件订阅分发器。
 * @implementation 处理 Worker 上行消息（pong、RPC 响应、Tier 2 host-call 转发、stream.* 背压控制、事件广播），并管理 subscribeWorkerEvents 订阅桶。
 * @updated 2026-12-26T00:46:00-08:00
 */
import { AppError } from '#shared/errors.js';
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
} from '../worker-protocol.js';
import type { WorkerDiagnosticsTracker } from './diagnostics.js';
import {
  sendSafe,
  workerKey,
  type ActiveWorker,
  type WorkerHostRuntimeConfig,
  type WorkerHostSharedState,
} from './types.js';

export interface WorkerIpcRouter {
  attachMessageHandler(active: ActiveWorker): void;
  subscribeWorkerEvents(
    pluginId: string,
    projectId: string | null,
    listener: (event: { event: string; payload?: unknown }) => void,
  ): () => void;
}

export function createWorkerIpcRouter(options: {
  config: WorkerHostRuntimeConfig;
  state: WorkerHostSharedState;
  diagnostics: WorkerDiagnosticsTracker;
}): WorkerIpcRouter {
  const { config, state, diagnostics } = options;
  const { streamWindowBytes, now } = config;
  const { eventSubscribers } = state;

  function attachMessageHandler(active: ActiveWorker): void {
    const { key, isTier2, child } = active;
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
          diagnostics.deleteCrashState(key);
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
        diagnostics.deleteCrashState(key);
        stream.handlers.onChunk(message.data, bytes);
        return;
      }

      if (isWorkerStreamEndMessage(message)) {
        const stream = active.streams.get(message.streamId);
        if (!stream) return;
        active.streams.delete(message.streamId);
        diagnostics.deleteCrashState(key);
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
  }

  function subscribeWorkerEvents(
    pluginId: string,
    projectId: string | null,
    listener: (event: { event: string; payload?: unknown }) => void,
  ): () => void {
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
  }

  return {
    attachMessageHandler,
    subscribeWorkerEvents,
  };
}
