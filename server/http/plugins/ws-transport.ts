/**
 * @file 提供 Tier 2 受信宿主扩展的 WebSocket 流式升级路由（/api/plugins/:pluginId/ws）。
 * @implementation 对齐终端双子协议模式（['atelier.plugin.v1', 'ticket.<64hex>']，handleProtocols 仅回显命名子协议），原子消费单次票据后委托 ws-session 桥接 ExtensionHost 流式会话。
 * @updated 2026-12-17T23:45:00+08:00
 */
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import {
  PLUGIN_WS_HEARTBEAT_MS,
  PLUGIN_WS_HEARTBEAT_TIMEOUT_MS,
  PLUGIN_WS_MAX_FRAME_BYTES,
  PLUGIN_WS_SUBPROTOCOL,
  PLUGIN_WS_TICKET_PREFIX,
} from '#shared/plugins/index.js';
import type { UpgradeRoute } from '../upgrade-dispatcher.js';
import type {
  ExternalPluginWorkerHost,
  PluginLifecycleService,
} from '#server/modules/plugins/index.js';
import { attachPluginWsSession } from './ws-session.js';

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
  highWaterBytes?: number;
  hardCapBytes?: number;
}): UpgradeRoute {
  const {
    lifecycle,
    workerHost,
    validateUpgrade,
    heartbeatMs = PLUGIN_WS_HEARTBEAT_MS,
    heartbeatTimeoutMs = PLUGIN_WS_HEARTBEAT_TIMEOUT_MS,
    highWaterBytes,
    hardCapBytes,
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
          attachPluginWsSession({
            ws,
            ticket,
            lifecycle,
            workerHost,
            heartbeatMs,
            heartbeatTimeoutMs,
            highWaterBytes,
            hardCapBytes,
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
