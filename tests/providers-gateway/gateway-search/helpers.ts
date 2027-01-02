/**
 * @file 联网搜索测试共享 HTTP 替身与请求读取辅助函数。
 * @implementation 封装本地回环 HTTP 监听/关闭生命周期与 JSON 请求体读取，供 gateway-search 子测试复用。
 * @updated 2027-01-01T22:55:00-08:00
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type RequestListener, type Server } from 'node:http';

export const searchRequest = { query: '今天新闻', domain: 'baidu.com' };

interface HttpFixture {
  server: Server;
  port: number;
  origin: string;
  close: () => Promise<void>;
}

export async function startHttpFixture(handler: RequestListener): Promise<HttpFixture> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const { port } = address;
  return {
    server,
    port,
    origin: `http://127.0.0.1:${port}`,
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}

export async function readRequestText(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

export async function readRequestJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const text = await readRequestText(req);
  return JSON.parse(text) as Record<string, unknown>;
}
