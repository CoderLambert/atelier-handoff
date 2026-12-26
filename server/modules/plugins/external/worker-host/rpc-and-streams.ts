/**
 * @file 外部插件 Worker IPC 消息路由、RPC 调用、多路复用流式通道与事件广播分发。
 * @implementation 处理 Worker 上行消息（pong、RPC 响应、Tier 2 host-call 转发、stream.* 背压控制、事件广播），并提供 call / openStream / subscribeWorkerEvents 接口。
 * @updated 2026-12-26T00:24:00-08:00
 */
import { randomUUID } from 'node:crypto';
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
  type ActiveWorkerStream,
  type PluginWorkerStreamHandle,
  type PluginWorkerStreamHandlers,
  type WorkerHostRuntimeConfig,
  type WorkerHostSharedState,
} from './types.js';

export interface WorkerRpcAndStreamsController {
  attachMessageHandler(active: ActiveWorker): void;
  call(
    pluginId: string,
    method: string,
    params?: unknown,
    callOptions?: {
      projectId?: string | null;
      timeoutMs?: number;
      signal?: AbortSignal;
      expectedDigest?: string;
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
}

export interface CreateWorkerRpcAndStreamsOptions {
  config: WorkerHostRuntimeConfig;
  state: WorkerHostSharedState;
  diagnostics: WorkerDiagnosticsTracker;
  ensureWorker: (pluginId: string, projectId?: string | null) => Promise<ActiveWorker>;
  killWorkerByKey: (key: string, pluginId: string, reason?: Error, stopTag?: string) => void;
}

export function createWorkerRpcAndStreams(
  options: CreateWorkerRpcAndStreamsOptions,
): WorkerRpcAndStreamsController {
  const { config, state, diagnostics, ensureWorker, killWorkerByKey } = options;
  const { lifecycle, defaultTimeoutMs, streamWindowBytes, now } = config;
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

  async function call(
    pluginId: string,
    method: string,
    params?: unknown,
    callOptions?: {
      projectId?: string | null;
      timeoutMs?: number;
      signal?: AbortSignal;
      expectedDigest?: string;
    },
  ): Promise<unknown> {
    const signal = callOptions?.signal;
    if (signal?.aborted) {
      throw new AppError('RUN_STOPPED', '运行已停止。', 409);
    }
    const normalizedProjectId = callOptions?.projectId ?? null;
    if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }
    const worker = await ensureWorker(pluginId, normalizedProjectId);
    if (signal?.aborted) {
      throw new AppError('RUN_STOPPED', '运行已停止。', 409);
    }
    if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }
    const latestRecord = lifecycle.getInstalledRecord(pluginId);
    if (!latestRecord || !latestRecord.grantedPermissions.includes('backend-worker')) {
      throw new AppError(
        'PLUGIN_PERMISSION_DENIED',
        `插件「${pluginId}」缺少执行后端 Worker 所需的 backend-worker 权限。`,
        403,
      );
    }
    if (callOptions?.expectedDigest && latestRecord.packageDigest !== callOptions.expectedDigest) {
      throw new AppError(
        'PLUGIN_PACKAGE_CHANGED',
        `插件「${pluginId}」包摘要已变更，当前调用已中止。`,
        409,
      );
    }
    const timeoutMs = callOptions?.timeoutMs ?? defaultTimeoutMs;
    const id = randomUUID();
    const startedAt = now();
    try {
      const result = await new Promise((resolve, reject) => {
        const onAbort = () => {
          const entry = worker.pending.get(id);
          if (!entry) return;
          clearTimeout(entry.timer);
          worker.pending.delete(id);
          entry.reject(new AppError('RUN_STOPPED', '运行已停止。', 409));
        };
        const cleanupAbort = () => {
          signal?.removeEventListener('abort', onAbort);
        };
        const timer = setTimeout(() => {
          cleanupAbort();
          if (worker.isTier2) {
            const entry = worker.pending.get(id);
            if (!entry) return;
            worker.pending.delete(id);
            entry.reject(
              new AppError(
                'PLUGIN_WORKER_TIMEOUT',
                `插件「${pluginId}」Worker 调用「${method}」超时（${timeoutMs}ms）。`,
                504,
              ),
            );
            return;
          }
          const timeoutError = new AppError(
            'PLUGIN_WORKER_TIMEOUT',
            `插件「${pluginId}」Worker 调用「${method}」超时（${timeoutMs}ms），已强制终止进程。`,
            504,
          );
          killWorkerByKey(worker.key, pluginId, timeoutError, 'rpc-timeout');
        }, timeoutMs);
        timer.unref?.();

        worker.pending.set(id, {
          resolve: (value) => {
            cleanupAbort();
            resolve(value);
          },
          reject: (error) => {
            cleanupAbort();
            reject(error);
          },
          timer,
        });
        if (signal) {
          signal.addEventListener('abort', onAbort, { once: true });
          if (signal.aborted) {
            onAbort();
            return;
          }
        }
        worker.lastActiveAt = now();
        if (!sendSafe(worker.child, { id, method, params: params ?? null })) {
          cleanupAbort();
          clearTimeout(timer);
          worker.pending.delete(id);
          reject(new AppError('PLUGIN_WORKER_IPC_ERROR', '无法向插件 Worker 发送消息。', 502));
        }
      });
      const finishedAt = now();
      diagnostics.recordRpcDiagnostic(pluginId, finishedAt - startedAt, finishedAt);
      return result;
    } catch (error) {
      const finishedAt = now();
      diagnostics.recordRpcDiagnostic(pluginId, finishedAt - startedAt, finishedAt, error);
      throw error;
    }
  }

  async function openStream(
    pluginId: string,
    request: {
      streamId?: string;
      method: string;
      params?: unknown;
      projectId?: string | null;
    },
    handlers: PluginWorkerStreamHandlers,
  ): Promise<PluginWorkerStreamHandle> {
    const normalizedProjectId = request.projectId ?? null;
    const record = lifecycle.getInstalledRecord(pluginId);
    if (!record) {
      throw new AppError('PLUGIN_NOT_FOUND', `未找到外部插件「${pluginId}」。`, 404);
    }
    if (record.trustLevel !== 'trusted-host') {
      throw new AppError(
        'PLUGIN_TRUST_REQUIRED',
        '多路复用流式通道仅向受信宿主（trusted-host）插件开放。',
        403,
      );
    }
    if (!lifecycle.isEnabled(pluginId, normalizedProjectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }

    const worker = await ensureWorker(pluginId, normalizedProjectId);
    const streamId = request.streamId?.trim() || `stream-${randomUUID()}`;
    if (worker.streams.has(streamId)) {
      throw new AppError('INVALID_INPUT', `流标识符「${streamId}」已处于打开状态。`, 409);
    }

    const entry: ActiveWorkerStream = {
      streamId,
      unackedBytes: 0,
      handlers,
    };
    worker.streams.set(streamId, entry);
    worker.lastActiveAt = now();

    if (
      !sendSafe(worker.child, {
        kind: 'stream.open',
        streamId,
        method: request.method,
        params: request.params ?? null,
        windowBytes: streamWindowBytes,
      })
    ) {
      worker.streams.delete(streamId);
      throw new AppError('PLUGIN_WORKER_IPC_ERROR', '无法向插件 Worker 发起流连接。', 502);
    }

    return {
      streamId,
      ack(bytes: number) {
        const current = worker.streams.get(streamId);
        if (!current) return;
        const delta = Math.max(0, Math.trunc(bytes));
        if (delta <= 0) return;
        const credited = Math.min(current.unackedBytes, delta);
        current.unackedBytes -= credited;
        worker.lastActiveAt = now();
        if (credited > 0) {
          sendSafe(worker.child, { kind: 'stream.ack', streamId, bytes: credited });
        }
      },
      cancel() {
        if (!worker.streams.delete(streamId)) return;
        worker.lastActiveAt = now();
        sendSafe(worker.child, { kind: 'stream.cancel', streamId });
      },
    };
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
    call,
    openStream,
    subscribeWorkerEvents,
  };
}
