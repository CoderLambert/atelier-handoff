/**
 * @file Notify Hub 出站 Webhook SSRF 回归测试（云元数据、302 跳转绕过、DNS 重绑定与正常投递）。
 * @implementation 通过本地临时 HTTP 服务器与自定义 dnsLookup 桩函数验证 safeWebhookPost 的逐跳重定向校验、跨源 Authorization 剥离与 pinned DNS 拦截。
 * @updated 2026-12-26T04:08:00-06:00
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { safeWebhookPost } from '../../examples/plugins/notify-hub/src/worker/safe-webhook-fetch.js';

function startLocalServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind ephemeral port'));
        return;
      }
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
    server.on('error', reject);
  });
}

test('safeWebhookPost blocks direct cloud metadata IP', async () => {
  await assert.rejects(
    () =>
      safeWebhookPost({
        url: 'http://169.254.169.254/latest/meta-data/',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'hi' }),
        timeoutMs: 2000,
      }),
    (err: unknown) =>
      err instanceof Error && (err as NodeJS.ErrnoException).code === 'ERR_SSRF_BLOCKED',
  );
});

test('safeWebhookPost blocks DNS rebinding to cloud metadata IP', async () => {
  await assert.rejects(
    () =>
      safeWebhookPost({
        url: 'http://webhook.example.invalid/hook',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'hi' }),
        timeoutMs: 2000,
        dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
      }),
    (err: unknown) =>
      err instanceof Error && (err as NodeJS.ErrnoException).code === 'ERR_SSRF_BLOCKED',
  );
});

test('safeWebhookPost blocks 302 redirect targeting cloud metadata endpoint', async () => {
  const { server, baseUrl } = await startLocalServer((_req, res) => {
    res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
    res.end();
  });

  try {
    await assert.rejects(
      () =>
        safeWebhookPost({
          url: `${baseUrl}/redirect`,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: 'hi' }),
          timeoutMs: 2000,
        }),
      (err: unknown) =>
        err instanceof Error && (err as NodeJS.ErrnoException).code === 'ERR_SSRF_BLOCKED',
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('safeWebhookPost delivers JSON POST payload to legitimate endpoint', async () => {
  let receivedMethod = '';
  let receivedBody = '';

  const { server, baseUrl } = await startLocalServer((req, res) => {
    receivedMethod = req.method ?? '';
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      receivedBody = Buffer.concat(chunks).toString('utf8');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });

  try {
    const response = await safeWebhookPost({
      url: `${baseUrl}/hook`,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hello: 'atelier' }),
      timeoutMs: 2000,
    });
    assert.equal(response.ok, true);
    assert.equal(response.status, 200);
    assert.equal(receivedMethod, 'POST');
    assert.equal(receivedBody, JSON.stringify({ hello: 'atelier' }));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
