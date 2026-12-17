/**
 * @file 提供 Tier 2 受信宿主扩展的 WebSocket 流式升级路由（/api/plugins/:pluginId/ws）。
 * @implementation 对齐终端双子协议模式（['atelier.plugin.v1', 'ticket.<64hex>']，handleProtocols 仅回显命名子协议），原子消费单次票据后桥接 ExternalPluginWorkerHost 的 RPC 与 256 KiB Credit 流式通道，并在插件停用、总开关关闭或断连时确定性取消全部活跃流。
 * @updated 2026-12-17T23:24:00+08:00
 */
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { AppError } from '#shared/errors.js';
import {
  PLUGIN_STREAM_WINDOW_BYTES,
  PLUGIN_WS_HEARTBEAT_MS,
  PLUGIN_WS_HEARTBEAT_TIMEOUT_MS,
  PLUGIN_WS_MAX_FRAME_BYTES,
  PLUGIN_WS_SUBPROTOCOL,
  PLUGIN_WS_TICKET_PREFIX,
  pluginWsClientFrameSchema,
  type PluginWsServerFrame,
} from '#shared/plugins/index.js';
import type { UpgradeRoute } from '../upgrade-dispatcher.js';
import type {
  ExternalPluginWorkerHost,
  PluginLifecycleService,
  PluginWorkerStreamHandle,
} from '#server/modules/plugins/index.js';

const PLUGIN_WS_PATH_RE = /^\/api\/plugins\/([^/]+)\/ws$/u;
const TICKET_PROTOCOL_RE = /^ticket\.[a-f0-9]{64}$/u;

function parsePluginIdFromPath(pathname: string): string | undefined {
  const match = PLUGIN_WS_PATH_RE.exec(pathname);
  if (!match?.[1]) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
}

export function createPluginWsUpgradeRoute(options: {
  lifecycle: PluginLifecycleService;
  workerHost: ExternalPluginWorkerHost;
  validateUpgrade(req: IncomingMessage): void;
  heartbeatMs?: number;
  heartbeatTimeoutMs?: number;
}): UpgradeRoute {
  const {
    lifecycle,
    workerHost,
    validateUpgrade,
    heartbeatMs = PLUGIN_WS_HEARTBEAT_MS,
    heartbeatTimeoutMs = PLUGIN_WS_HEARTBEAT_TIMEOUT_MS,
  } = options;

  const sockets = new Set<Duplex>();
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: PLUGIN_WS_MAX_FRAME_BYTES,
    perMessageDeflate: false,
    handleProtocols: (protocols) =>
      protocols.has(PLUGIN_WS_SUBPROTOCOL) ? PLUGIN_WS_SUBPROTOCOL : false,
  });

  let disposing = false;
  let disposal: Promise<void> | undefined;

  return {
    matches: (pathname) => PLUGIN_WS_PATH_RE.test(pathname),

    handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, url: URL) {
      sockets.add(socket);
      const handshakeTimer = setTimeout(() => socket.destroy(), 5000);
      handshakeTimer.unref?.();
      socket.once('close', () => {
        clearTimeout(handshakeTimer);
        sockets.delete(socket);
      });

      try {
        if (disposing || req.method !== 'GET') throw new Error('Closed');
        const pluginId = parsePluginIdFromPath(url.pathname);
        if (!pluginId) throw new Error('PluginId');

        validateUpgrade(req);
        const origin = req.headers.origin;
        if (!origin || new URL(origin).origin !== origin) throw new Error('Origin');

        const protocols =
          req.headers['sec-websocket-protocol']?.split(',').map((item) => item.trim()) ?? [];
        if (protocols.length !== 2 || !protocols.includes(PLUGIN_WS_SUBPROTOCOL)) {
          throw new Error('Protocol');
        }
        const proof = protocols.find((item) => TICKET_PROTOCOL_RE.test(item));
        if (!proof) throw new Error('Ticket');

        const ticket = workerHost.consumeWsTicket(
          proof.slice(PLUGIN_WS_TICKET_PREFIX.length),
          pluginId,
          origin,
        );

        wss.handleUpgrade(req, socket, head, (ws) => {
          clearTimeout(handshakeTimer);
          sockets.delete(socket);

          const openStreams = new Map<string, PluginWorkerStreamHandle>();
          let forceCloseTimer: ReturnType<typeof setTimeout> | undefined;
          let pongAt = Date.now();
          let incomingBytes = 0;
          let closed = false;

          const sendFrame = (frame: PluginWsServerFrame): void => {
            if (ws.readyState !== WebSocket.OPEN) return;
            try {
              ws.send(JSON.stringify(frame));
            } catch {
              /* Ignore send errors during peer disconnect. */
            }
          };

          const cleanupConnection = (closeCode?: string) => {
            if (closed) return;
            closed = true;
            clearInterval(heartbeat);
            unregisterLifecycle();
            unregisterKillSwitch();
            unsubscribeWorkerEvents();

            for (const stream of openStreams.values()) {
              stream.cancel();
            }
            openStreams.clear();

            if (closeCode) {
              if (ws.readyState === WebSocket.OPEN) {
                ws.close(1008, closeCode);
              }
              forceCloseTimer ??= setTimeout(() => ws.terminate(), 500);
              forceCloseTimer.unref?.();
            }
          };

          const unregisterLifecycle = lifecycle.registerHooks(ticket.pluginId, {
            onDisabled: (ctx) => {
              if (ticket.projectId === null) {
                if (!ctx.projectId) cleanupConnection('PLUGIN_DISABLED');
                return;
              }
              if (ctx.shouldAffectProject(ticket.projectId)) {
                cleanupConnection('PLUGIN_DISABLED');
              }
            },
          });

          const unregisterKillSwitch = lifecycle.registerTrustedHostKillSwitch(() => {
            cleanupConnection('PLUGIN_TRUST_REVOKED');
          });

          const unsubscribeWorkerEvents = workerHost.subscribeWorkerEvents(
            ticket.pluginId,
            ticket.projectId,
            (ev) => {
              sendFrame({ type: 'worker.event', event: ev.event, payload: ev.payload });
            },
          );

          const heartbeat = setInterval(() => {
            if (Date.now() - pongAt >= heartbeatTimeoutMs) {
              cleanupConnection('PLUGIN_WS_HEARTBEAT_TIMEOUT');
              return;
            }
            if (ws.readyState === WebSocket.OPEN) {
              ws.ping();
            }
          }, heartbeatMs);
          heartbeat.unref?.();

          ws.on('pong', () => {
            pongAt = Date.now();
          });
          ws.on('error', () => cleanupConnection());
          ws.once('close', () => {
            clearTimeout(forceCloseTimer);
            cleanupConnection();
          });

          sendFrame({
            type: 'ready',
            pluginId: ticket.pluginId,
            projectId: ticket.projectId,
            windowBytes: PLUGIN_STREAM_WINDOW_BYTES,
          });

          ws.on('message', (raw, isBinary) => {
            if (closed || isBinary) {
              cleanupConnection('PLUGIN_WS_PROTOCOL_ERROR');
              return;
            }
            const bytes = Array.isArray(raw)
              ? Buffer.concat(raw)
              : Buffer.isBuffer(raw)
                ? raw
                : Buffer.from(raw);
            incomingBytes += bytes.byteLength;
            if (incomingBytes > PLUGIN_WS_MAX_FRAME_BYTES * 2) {
              cleanupConnection('PLUGIN_WS_PROTOCOL_ERROR');
              return;
            }

            let parsedFrame: ReturnType<typeof pluginWsClientFrameSchema.safeParse>;
            try {
              parsedFrame = pluginWsClientFrameSchema.safeParse(
                JSON.parse(bytes.toString('utf8')),
              );
            } catch {
              incomingBytes -= bytes.byteLength;
              cleanupConnection('PLUGIN_WS_PROTOCOL_ERROR');
              return;
            }

            if (!parsedFrame.success) {
              incomingBytes -= bytes.byteLength;
              sendFrame({
                type: 'error',
                code: 'PLUGIN_WS_INVALID_FRAME',
                message: '插件 WebSocket 入站帧格式无效。',
              });
              return;
            }

            const frame = parsedFrame.data;
            const releaseBytes = () => {
              incomingBytes = Math.max(0, incomingBytes - bytes.byteLength);
            };

            if (frame.type === 'ping') {
              releaseBytes();
              sendFrame({ type: 'pong', ts: frame.ts });
              return;
            }

            if (frame.type === 'stream.ack') {
              releaseBytes();
              openStreams.get(frame.streamId)?.ack(frame.bytes);
              return;
            }

            if (frame.type === 'stream.cancel') {
              releaseBytes();
              const handle = openStreams.get(frame.streamId);
              openStreams.delete(frame.streamId);
              handle?.cancel();
              return;
            }

            if (frame.type === 'rpc.call') {
              void workerHost
                .call(ticket.pluginId, frame.method, frame.params, {
                  projectId: ticket.projectId,
                })
                .then((result) => {
                  sendFrame({ type: 'rpc.result', id: frame.id, ok: true, result });
                })
                .catch((error: unknown) => {
                  const code = error instanceof AppError ? error.code : 'PLUGIN_WORKER_ERROR';
                  const message = error instanceof Error ? error.message : 'Worker 调用失败。';
                  sendFrame({
                    type: 'rpc.result',
                    id: frame.id,
                    ok: false,
                    error: { code, message },
                  });
                })
                .finally(releaseBytes);
              return;
            }

            if (frame.type === 'stream.open') {
              if (openStreams.has(frame.streamId)) {
                releaseBytes();
                sendFrame({
                  type: 'stream.error',
                  streamId: frame.streamId,
                  error: {
                    code: 'PLUGIN_STREAM_DUPLICATE',
                    message: `流标识符 "${frame.streamId}" 已在使用中。`,
                  },
                });
                return;
              }

              let openedSent = false;
              let endedOrFailed = false;
              const emitOpenedOnce = () => {
                if (openedSent || endedOrFailed) return;
                openedSent = true;
                sendFrame({ type: 'stream.opened', streamId: frame.streamId });
              };

              void workerHost
                .openStream(
                  ticket.pluginId,
                  {
                    streamId: frame.streamId,
                    method: frame.method,
                    params: frame.params,
                    projectId: ticket.projectId,
                  },
                  {
                    onOpened: emitOpenedOnce,
                    onChunk: (data, chunkBytes) => {
                      emitOpenedOnce();
                      sendFrame({
                        type: 'stream.chunk',
                        streamId: frame.streamId,
                        data,
                        bytes: chunkBytes,
                      });
                    },
                    onEnd: (result) => {
                      emitOpenedOnce();
                      endedOrFailed = true;
                      openStreams.delete(frame.streamId);
                      sendFrame({ type: 'stream.end', streamId: frame.streamId, result });
                    },
                    onError: (error) => {
                      endedOrFailed = true;
                      openStreams.delete(frame.streamId);
                      sendFrame({ type: 'stream.error', streamId: frame.streamId, error });
                    },
                  },
                )
                .then((handle) => {
                  if (closed) {
                    handle.cancel();
                    return;
                  }
                  if (!endedOrFailed) {
                    openStreams.set(frame.streamId, handle);
                    emitOpenedOnce();
                  }
                })
                .catch((error: unknown) => {
                  const code = error instanceof AppError ? error.code : 'PLUGIN_STREAM_OPEN_FAILED';
                  const message = error instanceof Error ? error.message : '打开插件流失败。';
                  sendFrame({
                    type: 'stream.error',
                    streamId: frame.streamId,
                    error: { code, message },
                  });
                })
                .finally(releaseBytes);
            }
          });
        });
      } catch {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      }
    },

    dispose() {
      if (disposal) return disposal;
      disposing = true;
      for (const socket of sockets) socket.destroy();
      disposal = new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          for (const ws of wss.clients) ws.terminate();
        }, 250);
        timeout.unref?.();
        for (const ws of wss.clients) ws.close(1001, 'PLUGIN_WS_SHUTDOWN');
        wss.close(() => {
          clearTimeout(timeout);
          resolve();
        });
      });
      return disposal;
    },
  };
}
