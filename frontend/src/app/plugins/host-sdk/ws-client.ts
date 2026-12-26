/**
 * @file 管理 Tier 2 插件前端到服务端 ExtensionHost 的多路复用 WebSocket 流式客户端。
 * @implementation 使用 POST /ws-ticket 获取单次票据并以 ['atelier.plugin.v1', 'ticket.<64hex>'] 双子协议握手；对每条流按异步 onChunk 完成节奏自动回传 stream.ack 实现端到端 Credit 背压，统一隔离 onOpened/onChunk/onEnd/onError 回调异常并记录告警与通知 onError，在插件卸载时确定性关闭全部套接字。
 * @updated 2026-12-25T20:15:00-08:00
 */
import {
  PLUGIN_WS_SUBPROTOCOL,
  PLUGIN_WS_TICKET_PREFIX,
  type AtelierHostWorkerStreamHandlers,
  type AtelierHostWorkerStreamSubscription,
  type PluginWsClientFrame,
  type PluginWsServerFrame,
  type PluginWsTicketResponse,
} from '@shared/plugins';
import { requestPluginWsTicket } from '@/use-query/plugins/use-plugin-ws-ticket';

export interface MinimalWebSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open' | 'close' | 'error', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { readonly data?: unknown }) => void): void;
}

export type PluginWebSocketFactory = (url: string, protocols: string[]) => MinimalWebSocket;

interface ActiveClientStream {
  readonly handlers: AtelierHostWorkerStreamHandlers;
  deliveryChain: Promise<void>;
  cancelled: boolean;
}

interface ActiveWsChannel {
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

function channelKey(pluginId: string, projectId: string | null): string {
  return `${pluginId}::${projectId ?? 'global'}`;
}

function defaultResolveWsUrl(wsPath: string): string {
  const loc = typeof window !== 'undefined' ? window.location : undefined;
  const proto = loc?.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = loc?.host || '127.0.0.1:4317';
  return `${proto}//${host}${wsPath}`;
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

const defaultWsFactory: PluginWebSocketFactory = (url, protocols) => new WebSocket(url, protocols);

export class PluginStreamingWsClient {
  private readonly requestTicket: (
    pluginId: string,
    projectId?: string | null,
  ) => Promise<PluginWsTicketResponse>;
  private readonly createSocket: PluginWebSocketFactory;
  private readonly resolveWsUrl: (wsPath: string) => string;
  private readonly readyTimeoutMs: number;
  private readonly channels = new Map<string, ActiveWsChannel>();
  private readonly connecting = new Map<string, Promise<ActiveWsChannel>>();
  private readonly pendingAborts = new Map<string, () => void>();
  private readonly pluginEpochs = new Map<string, number>();
  private globalEpoch = 0;
  private streamSeq = 0;

  constructor(options?: {
    requestTicket?: (
      pluginId: string,
      projectId?: string | null,
    ) => Promise<PluginWsTicketResponse>;
    createSocket?: PluginWebSocketFactory;
    resolveWsUrl?: (wsPath: string) => string;
    readyTimeoutMs?: number;
  }) {
    this.requestTicket = options?.requestTicket ?? requestPluginWsTicket;
    this.createSocket = options?.createSocket ?? defaultWsFactory;
    this.resolveWsUrl = options?.resolveWsUrl ?? defaultResolveWsUrl;
    this.readyTimeoutMs = options?.readyTimeoutMs ?? 10_000;
  }

  private getEpoch(pluginId: string): { global: number; plugin: number } {
    return {
      global: this.globalEpoch,
      plugin: this.pluginEpochs.get(pluginId) ?? 0,
    };
  }

  private isEpochStale(pluginId: string, snapshot: { global: number; plugin: number }): boolean {
    return (
      this.globalEpoch !== snapshot.global ||
      (this.pluginEpochs.get(pluginId) ?? 0) !== snapshot.plugin
    );
  }

  private invokeOnErrorSafely(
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

  private reportStreamCallbackError(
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
      this.invokeOnErrorSafely(pluginId, streamId, stream, {
        code: 'PLUGIN_STREAM_HANDLER_ERROR',
        message: formatStreamHandlerError(err),
      });
    }
  }

  private sendFrame(channel: ActiveWsChannel, frame: PluginWsClientFrame): void {
    if (channel.closed || channel.ws.readyState !== 1) return;
    try {
      channel.ws.send(JSON.stringify(frame));
    } catch {
      /* Ignore send errors during socket teardown. */
    }
  }

  private async ensureChannel(
    pluginId: string,
    projectId: string | null,
  ): Promise<ActiveWsChannel> {
    const key = channelKey(pluginId, projectId);
    const existing = this.channels.get(key);
    if (existing && !existing.closed && existing.ws.readyState === 1) {
      return existing;
    }
    const inflight = this.connecting.get(key);
    if (inflight) return inflight;

    const epochSnapshot = this.getEpoch(pluginId);

    const connectTask = (async (): Promise<ActiveWsChannel> => {
      const ticket = await this.requestTicket(pluginId, projectId);
      if (this.isEpochStale(pluginId, epochSnapshot)) {
        throw new Error('插件已卸载，取消建立流式连接。');
      }
      const url = this.resolveWsUrl(ticket.wsPath);
      const ws = this.createSocket(url, [
        PLUGIN_WS_SUBPROTOCOL,
        `${PLUGIN_WS_TICKET_PREFIX}${ticket.ticket}`,
      ]);

      let resolveReady: () => void = () => {};
      let rejectReady: (error: Error) => void = () => {};
      let readySettled = false;
      let readyTimer: ReturnType<typeof setTimeout> | undefined;
      const clearReadyTimer = () => {
        if (readyTimer !== undefined) {
          clearTimeout(readyTimer);
          readyTimer = undefined;
        }
      };
      const readyPromise = new Promise<void>((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
      });

      const channel: ActiveWsChannel = {
        key,
        pluginId,
        projectId,
        ws,
        readyPromise,
        streams: new Map(),
        eventListeners: new Set(),
        closed: false,
      };

      const failAllStreams = (code: string, message: string) => {
        clearReadyTimer();
        if (channel.closed) return;
        channel.closed = true;
        if (this.channels.get(key) === channel) {
          this.channels.delete(key);
        }
        if (!readySettled) {
          readySettled = true;
          rejectReady(new Error(message));
        }
        for (const [streamId, stream] of channel.streams.entries()) {
          stream.cancelled = true;
          this.invokeOnErrorSafely(channel.pluginId, streamId, stream, { code, message });
        }
        channel.streams.clear();
        channel.eventListeners.clear();
      };

      const abortPending = () => {
        if (readySettled) return;
        try {
          ws.close(1000, 'PLUGIN_UNLOADED');
        } catch {
          /* Ignore close errors on aborted socket. */
        }
        failAllStreams('PLUGIN_UNLOADED', '插件已卸载，取消建立流式连接。');
      };
      this.pendingAborts.set(key, abortPending);

      readyTimer = setTimeout(
        () => {
          if (readySettled) return;
          try {
            ws.close(1008, 'READY_TIMEOUT');
          } catch {
            /* Ignore close errors on stalled socket. */
          }
          failAllStreams('PLUGIN_WS_TIMEOUT', '插件流式连接握手超时。');
        },
        Math.max(10, this.readyTimeoutMs),
      );

      ws.addEventListener('message', (ev) => {
        if (typeof ev.data !== 'string') return;
        let frame: PluginWsServerFrame;
        try {
          frame = JSON.parse(ev.data) as PluginWsServerFrame;
        } catch {
          return;
        }

        if (frame.type === 'ready') {
          clearReadyTimer();
          if (!readySettled) {
            readySettled = true;
            resolveReady();
          }
          return;
        }

        if (frame.type === 'stream.opened') {
          const stream = channel.streams.get(frame.streamId);
          if (stream && !stream.cancelled) {
            try {
              const result: unknown = stream.handlers.onOpened?.();
              if (isPromiseLike(result)) {
                void Promise.resolve(result).catch((err: unknown) => {
                  this.reportStreamCallbackError(
                    channel.pluginId,
                    frame.streamId,
                    stream,
                    'onOpened',
                    err,
                  );
                });
              }
            } catch (err) {
              this.reportStreamCallbackError(
                channel.pluginId,
                frame.streamId,
                stream,
                'onOpened',
                err,
              );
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
              this.reportStreamCallbackError(
                channel.pluginId,
                frame.streamId,
                stream,
                'onChunk',
                err,
              );
            })
            .then(() => {
              if (!stream.cancelled && chunkBytes > 0) {
                this.sendFrame(channel, {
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
              this.reportStreamCallbackError(
                channel.pluginId,
                frame.streamId,
                stream,
                'onEnd',
                err,
              );
            });
          return;
        }

        if (frame.type === 'stream.error') {
          const stream = channel.streams.get(frame.streamId);
          if (!stream) return;
          channel.streams.delete(frame.streamId);
          stream.cancelled = true;
          this.invokeOnErrorSafely(channel.pluginId, frame.streamId, stream, frame.error);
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
      });

      ws.addEventListener('error', () => {
        failAllStreams('PLUGIN_WS_ERROR', '插件流式连接发生异常。');
      });
      ws.addEventListener('close', () => {
        failAllStreams('PLUGIN_WS_CLOSED', '插件流式连接已关闭。');
      });

      await readyPromise;
      if (this.isEpochStale(pluginId, epochSnapshot)) {
        channel.closed = true;
        try {
          ws.close(1000, 'PLUGIN_UNLOADED');
        } catch {
          /* Ignore close errors. */
        }
        throw new Error('插件已卸载，关闭刚就绪的流式连接。');
      }
      this.channels.set(key, channel);
      return channel;
    })();

    this.connecting.set(key, connectTask);
    try {
      return await connectTask;
    } finally {
      if (this.connecting.get(key) === connectTask) {
        this.connecting.delete(key);
        this.pendingAborts.delete(key);
      }
    }
  }

  async openStream<TChunk = unknown, TResult = unknown>(
    pluginId: string,
    projectId: string | null,
    method: string,
    params: unknown,
    handlers: AtelierHostWorkerStreamHandlers<TChunk, TResult>,
  ): Promise<AtelierHostWorkerStreamSubscription> {
    const channel = await this.ensureChannel(pluginId, projectId);
    const streamId = `cstream-${++this.streamSeq}`;
    const entry: ActiveClientStream = {
      handlers: handlers as AtelierHostWorkerStreamHandlers,
      deliveryChain: Promise.resolve(),
      cancelled: false,
    };
    channel.streams.set(streamId, entry);
    this.sendFrame(channel, {
      type: 'stream.open',
      streamId,
      method,
      params,
    });

    return Object.freeze({
      streamId,
      cancel: () => {
        if (entry.cancelled) return;
        entry.cancelled = true;
        if (channel.streams.delete(streamId)) {
          this.sendFrame(channel, { type: 'stream.cancel', streamId });
        }
      },
    });
  }

  async subscribeEvents(
    pluginId: string,
    projectId: string | null,
    listener: (event: { readonly event: string; readonly payload?: unknown }) => void,
  ): Promise<() => void> {
    const channel = await this.ensureChannel(pluginId, projectId);
    channel.eventListeners.add(listener);
    let removed = false;
    return () => {
      if (removed) return;
      removed = true;
      channel.eventListeners.delete(listener);
    };
  }

  closePlugin(pluginId: string): void {
    this.pluginEpochs.set(pluginId, (this.pluginEpochs.get(pluginId) ?? 0) + 1);
    const prefix = `${pluginId}::`;
    for (const [key, abort] of [...this.pendingAborts.entries()]) {
      if (!key.startsWith(prefix)) continue;
      this.pendingAborts.delete(key);
      abort();
    }
    for (const [key, channel] of [...this.channels.entries()]) {
      if (!key.startsWith(prefix)) continue;
      channel.closed = true;
      this.channels.delete(key);
      for (const stream of channel.streams.values()) {
        stream.cancelled = true;
      }
      channel.streams.clear();
      channel.eventListeners.clear();
      try {
        channel.ws.close(1000, 'PLUGIN_UNLOADED');
      } catch {
        /* Ignore close errors. */
      }
    }
  }

  closeAll(): void {
    this.globalEpoch += 1;
    for (const abort of [...this.pendingAborts.values()]) {
      abort();
    }
    this.pendingAborts.clear();
    for (const channel of this.channels.values()) {
      channel.closed = true;
      for (const stream of channel.streams.values()) {
        stream.cancelled = true;
      }
      channel.streams.clear();
      channel.eventListeners.clear();
      try {
        channel.ws.close(1000, 'CLIENT_DISPOSED');
      } catch {
        /* Ignore close errors. */
      }
    }
    this.channels.clear();
  }
}

export const pluginStreamingWsClient = new PluginStreamingWsClient();
