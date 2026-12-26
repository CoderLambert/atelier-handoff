/**
 * @file 插件流式 WebSocket 服务端帧分发器与回调异常隔离工具。
 * @implementation 处理 ready、stream.opened、stream.chunk（含 Credit ack 背压）、stream.end、stream.error 与 worker.event 帧分发。
 * @updated 2026-12-26T06:53:00-08:00
 */
import type {
  AtelierHostWorkerStreamHandlers,
  PluginWsClientFrame,
  PluginWsServerFrame,
} from '@shared/plugins';

export interface MinimalWebSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open' | 'close' | 'error', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { readonly data?: unknown }) => void): void;
}

export type PluginWebSocketFactory = (url: string, protocols: string[]) => MinimalWebSocket;

export interface ActiveClientStream {
  readonly handlers: AtelierHostWorkerStreamHandlers;
  deliveryChain: Promise<void>;
  cancelled: boolean;
}

export interface ActiveWsChannel {
  readonly key: string;
  readonly pluginId: string;
  readonly projectId: string | null;
  readonly ws: MinimalWebSocket;
  readonly readyPromise: Promise<void>;
  readonly streams: Map<string, ActiveClientStream>;
  readonly eventListeners: Set<
    (event: { readonly event: string; readonly payload?: unknown }) => void
  >;
  closed: boolean;
}

function formatStreamHandlerError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err);
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value instanceof Promise ||
    (typeof value === 'object' &&
      value !== null &&
      'then' in value &&
      typeof (value as { readonly then?: unknown }).then === 'function')
  );
}

export function invokeStreamOnErrorSafely(
  pluginId: string,
  streamId: string,
  stream: ActiveClientStream,
  error: { readonly code: string; readonly message: string },
): void {
  try {
    const result: unknown = stream.handlers.onError?.(error);
    if (isPromiseLike(result)) {
      void Promise.resolve(result).catch((handlerErr: unknown) => {
        console.warn(
          `[plugin-ws] onError handler rejected (plugin=${pluginId}, stream=${streamId}):`,
          handlerErr,
        );
      });
    }
  } catch (handlerErr) {
    console.warn(
      `[plugin-ws] onError handler failed (plugin=${pluginId}, stream=${streamId}):`,
      handlerErr,
    );
  }
}

export function reportStreamCallbackError(
  pluginId: string,
  streamId: string,
  stream: ActiveClientStream,
  callbackName: 'onOpened' | 'onChunk' | 'onEnd',
  err: unknown,
): void {
  console.warn(
    `[plugin-ws] ${callbackName} handler failed (plugin=${pluginId}, stream=${streamId}):`,
    err,
  );
  if (!stream.cancelled) {
    invokeStreamOnErrorSafely(pluginId, streamId, stream, {
      code: 'PLUGIN_STREAM_HANDLER_ERROR',
      message: formatStreamHandlerError(err),
    });
  }
}

export function dispatchPluginWsServerFrame(
  channel: ActiveWsChannel,
  frame: PluginWsServerFrame,
  callbacks: {
    readonly onReady: () => void;
    readonly sendFrame: (frame: PluginWsClientFrame) => void;
  },
): void {
  if (frame.type === 'ready') {
    callbacks.onReady();
    return;
  }

  if (frame.type === 'stream.opened') {
    const stream = channel.streams.get(frame.streamId);
    if (stream && !stream.cancelled) {
      try {
        const result: unknown = stream.handlers.onOpened?.();
        if (isPromiseLike(result)) {
          void Promise.resolve(result).catch((err: unknown) => {
            reportStreamCallbackError(channel.pluginId, frame.streamId, stream, 'onOpened', err);
          });
        }
      } catch (err) {
        reportStreamCallbackError(channel.pluginId, frame.streamId, stream, 'onOpened', err);
      }
    }
    return;
  }

  if (frame.type === 'stream.chunk') {
    const stream = channel.streams.get(frame.streamId);
    if (!stream || stream.cancelled) return;
    const chunkBytes = frame.bytes;
    stream.deliveryChain = stream.deliveryChain
      .then(() => {
        if (stream.cancelled) return;
        return stream.handlers.onChunk(frame.data);
      })
      .catch((err: unknown) => {
        reportStreamCallbackError(channel.pluginId, frame.streamId, stream, 'onChunk', err);
      })
      .then(() => {
        if (!stream.cancelled && chunkBytes > 0) {
          callbacks.sendFrame({
            type: 'stream.ack',
            streamId: frame.streamId,
            bytes: chunkBytes,
          });
        }
      });
    return;
  }

  if (frame.type === 'stream.end') {
    const stream = channel.streams.get(frame.streamId);
    if (!stream) return;
    channel.streams.delete(frame.streamId);
    void stream.deliveryChain
      .then(() => {
        if (!stream.cancelled) {
          return stream.handlers.onEnd?.(frame.result);
        }
      })
      .catch((err: unknown) => {
        reportStreamCallbackError(channel.pluginId, frame.streamId, stream, 'onEnd', err);
      });
    return;
  }

  if (frame.type === 'stream.error') {
    const stream = channel.streams.get(frame.streamId);
    if (!stream) return;
    channel.streams.delete(frame.streamId);
    stream.cancelled = true;
    invokeStreamOnErrorSafely(channel.pluginId, frame.streamId, stream, frame.error);
    return;
  }

  if (frame.type === 'worker.event') {
    for (const listener of [...channel.eventListeners]) {
      try {
        const maybePromise: unknown = listener({
          event: frame.event,
          payload: frame.payload,
        });
        if (isPromiseLike(maybePromise)) {
          void Promise.resolve(maybePromise).catch((err: unknown) => {
            console.warn(
              `[plugin-ws] worker.event listener rejected (${channel.pluginId}/${frame.event}):`,
              err,
            );
          });
        }
      } catch (err) {
        console.warn(
          `[plugin-ws] worker.event listener threw (${channel.pluginId}/${frame.event}):`,
          err,
        );
      }
    }
  }
}
