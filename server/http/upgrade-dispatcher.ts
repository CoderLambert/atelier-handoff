/**
 * @file 集中分发 HTTP Server 的 WebSocket upgrade 请求。
 * @implementation 按路径精确路由至人工终端（/api/terminals/stream）或 Tier 2 插件流式通道（/api/plugins/:pluginId/ws），未知升级路径统一回 404 关闭，消除多模块独立监听 upgrade 互相抢发 403 的冲突。
 * @updated 2026-12-17T23:12:00+08:00
 */
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';

export interface UpgradeRoute {
  matches(pathname: string): boolean;
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, url: URL): void;
  dispose(): Promise<void>;
}

function rejectUpgradeSocket(socket: Duplex, statusLine: string): void {
  try {
    socket.end(`HTTP/1.1 ${statusLine}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  } catch {
    socket.destroy();
  }
}

export function registerUpgradeDispatcher(
  server: Server,
  routes: readonly UpgradeRoute[],
  options?: { isShuttingDown?: () => boolean },
): { dispose(): Promise<void> } {
  let disposing = false;
  let disposal: Promise<void> | undefined;

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (disposing || options?.isShuttingDown?.()) {
      rejectUpgradeSocket(socket, '503 Service Unavailable');
      return;
    }
    const rawUrl = req.url ?? '/';
    if (req.method !== 'GET' || !rawUrl.startsWith('/') || rawUrl.startsWith('//')) {
      rejectUpgradeSocket(socket, '400 Bad Request');
      return;
    }
    let url: URL;
    try {
      url = new URL(rawUrl, 'http://localhost');
    } catch {
      rejectUpgradeSocket(socket, '400 Bad Request');
      return;
    }

    const matched = routes.find((route) => route.matches(url.pathname));
    if (!matched) {
      rejectUpgradeSocket(socket, '404 Not Found');
      return;
    }
    matched.handleUpgrade(req, socket, head, url);
  };

  server.on('upgrade', onUpgrade);

  return {
    dispose() {
      if (disposal) return disposal;
      disposing = true;
      server.off('upgrade', onUpgrade);
      disposal = Promise.all(routes.map((route) => route.dispose())).then(() => undefined);
      return disposal;
    },
  };
}
