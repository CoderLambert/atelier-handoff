/**
 * @file 处理插件 WebSocket 的 stream.open 建流与回调转发。
 * @implementation 维护 pendingStreams 与 openStreams 状态迁移，保证 stream.opened 仅发送一次并在取消或断连时回收句柄。
 * @updated 2026-12-27T04:12:00-06:00
 */
import { AppError } from '#shared/errors.js';
import type { PluginWsServerFrame } from '#shared/plugins/index.js';
import type {
  ExternalPluginWorkerHost,
  PluginWorkerStreamHandle,
} from '#server/modules/plugins/index.js';

export interface HandlePluginStreamOpenOptions {
  workerHost: ExternalPluginWorkerHost;
  pluginId: string;
  projectId: string | null;
  streamId: string;
  method: string;
  params: unknown;
  openStreams: Map<string, PluginWorkerStreamHandle>;
  pendingStreams: Map<string, { cancelled: boolean }>;
  deferredAcks: Map<string, number>;
  isClosed(): boolean;
  sendFrame(frame: PluginWsServerFrame, droppable?: boolean): void;
  releaseBytes(): void;
}

export function handlePluginStreamOpen(options: HandlePluginStreamOpenOptions): void {
  const {
    workerHost,
    pluginId,
    projectId,
    streamId,
    method,
    params,
    openStreams,
    pendingStreams,
    deferredAcks,
    isClosed,
    sendFrame,
    releaseBytes,
  } = options;

  if (openStreams.has(streamId) || pendingStreams.has(streamId)) {
    releaseBytes();
    sendFrame({
      type: 'stream.error',
      streamId,
      error: {
        code: 'PLUGIN_STREAM_DUPLICATE',
        message: `流标识符 "${streamId}" 已在使用中。`,
      },
    });
    return;
  }

  const pendingEntry = { cancelled: false };
  pendingStreams.set(streamId, pendingEntry);
  let openedSent = false;
  let endedOrFailed = false;
  const emitOpenedOnce = () => {
    if (openedSent || endedOrFailed || pendingEntry.cancelled || isClosed()) return;
    openedSent = true;
    sendFrame({ type: 'stream.opened', streamId });
  };

  void workerHost
    .openStream(
      pluginId,
      { streamId, method, params, projectId },
      {
        onOpened: emitOpenedOnce,
        onChunk: (data, chunkBytes) => {
          if (pendingEntry.cancelled || isClosed()) return;
          emitOpenedOnce();
          sendFrame({ type: 'stream.chunk', streamId, data, bytes: chunkBytes });
        },
        onEnd: (result) => {
          pendingStreams.delete(streamId);
          deferredAcks.delete(streamId);
          endedOrFailed = true;
          openStreams.delete(streamId);
          if (pendingEntry.cancelled || isClosed()) return;
          emitOpenedOnce();
          sendFrame({ type: 'stream.end', streamId, result });
        },
        onError: (error) => {
          pendingStreams.delete(streamId);
          deferredAcks.delete(streamId);
          endedOrFailed = true;
          openStreams.delete(streamId);
          if (pendingEntry.cancelled || isClosed()) return;
          sendFrame({ type: 'stream.error', streamId, error });
        },
      },
    )
    .then((handle) => {
      pendingStreams.delete(streamId);
      if (isClosed() || pendingEntry.cancelled) {
        handle.cancel();
        return;
      }
      if (!endedOrFailed) {
        openStreams.set(streamId, handle);
        emitOpenedOnce();
      }
    })
    .catch((error: unknown) => {
      pendingStreams.delete(streamId);
      deferredAcks.delete(streamId);
      if (isClosed() || pendingEntry.cancelled) return;
      sendFrame({
        type: 'stream.error',
        streamId,
        error: {
          code: error instanceof AppError ? error.code : 'PLUGIN_STREAM_OPEN_FAILED',
          message: error instanceof Error ? error.message : '打开插件流失败。',
        },
      });
    })
    .finally(releaseBytes);
}
