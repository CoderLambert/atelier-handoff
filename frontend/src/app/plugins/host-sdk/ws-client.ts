/**
 * @file 管理 Tier 2 插件前端到服务端 ExtensionHost 的多路复用 WebSocket 流式客户端。
 * @implementation 使用 POST /ws-ticket 获取单次票据并以 ['atelier.plugin.v1', 'ticket.<64hex>'] 双子协议握手；对每条流按异步 onChunk 完成节奏自动回传 stream.ack 实现端到端 Credit 背压，并在插件卸载时确定性关闭全部套接字。
 * @updated 2026-12-17T23:28:00+08:00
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

const defaultWsFactory: PluginWebSocketFactory = (url, protocols) => new WebSocket(url, protocols);

export class PluginStreamingWsClient {
  private readonly requestTicket: (
    pluginId: string,
    projectId?: string | null,
  ) => Promise<PluginWsTicketResponse>;
  private readonly createSocket: PluginWebSocketFactory;
  private readonly resolveWsUrl: (wsPath: string) => string;
  private readonly channels = new Map<string, ActiveWsChannel>();
  private readonly connecting = new Map<string, Promise<ActiveWsChannel>>();
  private streamSeq = 0;

  constructor(options?: {
    requestTicket?: (
      pluginId: string,
      projectId?: string | null,
    ) => Promise<PluginWsTicketResponse>;
    createSocket?: PluginWebSocketFactory;
    resolveWsUrl?: (wsPath: string) => string;
  }) {
    this.requestTicket = options?.requestTicket ?? requestPluginWsTicket;
    this.createSocket = options?.createSocket ?? defaultWsFactory;
    this.resolveWsUrl = options?.resolveWsUrl ?? defaultResolveWsUrl;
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

    const connectTask = (async (): Promise<ActiveWsChannel> => {
      const ticket = await this.requestTicket(pluginId, projectId);
      const url = this.resolveWsUrl(ticket.wsPath);
      const ws = this.createSocket(url, [
        PLUGIN_WS_SUBPROTOCOL,
        `${PLUGIN_WS_TICKET_PREFIX}${ticket.ticket}`,
      ]);

      let resolveReady!: () => void;
      let rejectReady!: (error: Error) => void;
      let readySettled = false;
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
        if (channel.closed) return;
        channel.closed = true;
        if (this.channels.get(key) === channel) {
          this.channels.delete(key);
        }
        if (!readySettled) {
          readySettled = true;
          rejectReady(new Error(message));
        }
        for (const stream of channel.streams.values()) {
          stream.cancelled = true;
          try {
            stream.handlers.onError?.({ code, message });
          } catch {
            /* Isolate handler errors. */
          }
        }
        channel.streams.clear();
        channel.eventListeners.clear();
      };

      ws.addEventListener('message', (ev) => {
        if (typeof ev.data !== 'string') return;
        let frame: PluginWsServerFrame;
        try {
          frame = JSON.parse(ev.data) as PluginWsServerFrame;
        } catch {
          return;
        }

        if (frame.type === 'ready') {
          if (!readySettled) {
            readySettled = true;
            resolveReady();
          }
          return;
        }

        if (frame.type === 'stream.opened') {
          const stream = channel.streams.get(frame.streamId);
          if (stream && !stream.cancelled) {
            stream.handlers.onOpened?.();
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
            .catch(() => {
              /* Isolate plugin onChunk errors while preserving flow-control acks. */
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
          void stream.deliveryChain.then(() => {
            if (!stream.cancelled) {
              stream.handlers.onEnd?.(frame.result);
            }
          });
          return;
        }

        if (frame.type === 'stream.error') {
          const stream = channel.streams.get(frame.streamId);
          if (!stream) return;
          channel.streams.delete(frame.streamId);
          stream.cancelled = true;
          stream.handlers.onError?.(frame.error);
          return;
        }

        if (frame.type === 'worker.event') {
          for (const listener of [...channel.eventListeners]) {
            try {
              listener({ event: frame.event, payload: frame.payload });
            } catch {
              /* Isolate listener errors. */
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
      this.channels.set(key, channel);
      return channel;
    })();

    this.connecting.set(key, connectTask);
    try {
      return await connectTask;
    } finally {
      if (this.connecting.get(key) === connectTask) {
        this.connecting.delete(key);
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
    const prefix = `${pluginId}::`;
    for (const [key, channel] of [...this.channels.entries()]) {
      if (!key.startsWith(prefix)) continue;
      channel.closed = true;
      this.channels.delete(key);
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
    for (const channel of this.channels.values()) {
      channel.closed = true;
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
