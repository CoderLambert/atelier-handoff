/**
 * @file 提供本地零外网 HTTP 网关与出站请求替身服务。
 * @implementation 绑定 127.0.0.1 随机空闲端口，响应网关健康/模型探测与 /e2e/echo 出站回显接口，并记录收到的请求头与正文供插件出站脱敏与契约断言使用。
 * @updated 2026-12-30T23:10:00+08:00
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { MockGatewayHandle, MockGatewayRequestRecord } from '#e2e/contracts/runtime.js';

async function readRequestBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body, 'utf8'),
  });
  res.end(body);
}

export async function startMockGateway(): Promise<MockGatewayHandle> {
  const records: MockGatewayRequestRecord[] = [];

  const server = createServer((req, res) => {
    void (async () => {
      try {
        const method = req.method ?? 'GET';
        const url = req.url ?? '/';
        const body = await readRequestBody(req);
        records.push({
          method,
          url,
          headers: { ...req.headers },
          body,
        });

        if (url === '/health' || url === '/api/health') {
          sendJson(res, 200, { ok: true, mode: 'e2e-mock-gateway' });
          return;
        }

        if (url === '/v1/models') {
          sendJson(res, 200, { object: 'list', data: [] });
          return;
        }

        if (url.startsWith('/e2e/echo')) {
          sendJson(res, 200, {
            ok: true,
            method,
            url,
            receivedAuthHeader: typeof req.headers.authorization === 'string',
            receivedApiKeyHeader: typeof req.headers['x-api-key'] === 'string',
            marker: 'mock-echo-ok',
          });
          return;
        }

        sendJson(res, 404, { ok: false, error: 'not_found', path: url });
      } catch (error) {
        if (!res.headersSent) {
          const message = error instanceof Error ? error.message : String(error);
          sendJson(res, 500, { ok: false, error: 'mock_gateway_error', message });
        } else {
          res.end();
        }
      }
    })();
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', rejectListen);
      resolveListen();
    });
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Failed to bind E2E mock gateway on loopback address.');
  }

  const origin = `http://127.0.0.1:${String(address.port)}`;

  return {
    origin,
    get requests() {
      return records;
    },
    clearRequests() {
      records.length = 0;
    },
    async close() {
      await new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      });
    },
  };
}
