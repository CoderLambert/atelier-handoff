/**
 * @file 验证 community.api-studio 插件真实本地 HTTP 出站请求与响应视图密钥脱敏展示。
 * @implementation 启动本地 127.0.0.1 临时回显服务，通过 API Studio 配置 Bearer 密钥发起真实请求，断言服务端收到真实令牌且 UI Actual Request 视图已完成脱敏。
 * @updated 2026-12-30T15:32:00+08:00
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '#e2e/fixtures.js';

interface LocalEchoServerHandle {
  readonly url: string;
  readonly getLastAuthorizationHeader: () => string | undefined;
  readonly close: () => Promise<void>;
}

async function startLocalEchoServer(): Promise<LocalEchoServerHandle> {
  let lastAuthHeader: string | undefined;
  const server = http.createServer((req, res) => {
    const authHeader = req.headers.authorization;
    lastAuthHeader = Array.isArray(authHeader) ? authHeader.join(', ') : authHeader;
    const payload = JSON.stringify({
      ok: true,
      receivedAuth: Boolean(lastAuthHeader),
      method: req.method ?? 'GET',
      path: req.url ?? '/',
    });
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(payload),
    });
    res.end(payload);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}/api/echo`,
    getLastAuthorizationHeader: () => lastAuthHeader,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

test.describe('API Studio outbound request and secret redaction', () => {
  test('sends request to local mock HTTP endpoint and redacts Bearer secret in UI', async ({
    seedProject,
    seedPlugin,
    hostShell,
    apiStudio,
    step,
    captureThemes,
  }) => {
    const secretToken = 'sk-e2e-top-secret-bearer-token-987654321';
    const echoServer = await startLocalEchoServer();

    try {
      await step('seed isolated project and install api-studio plugin', async () => {
        await seedProject();
        const response = await seedPlugin('api-studio');
        expect(response.installed.id).toBe('community.api-studio');
      });

      await step('open API Studio route surface', async () => {
        await hostShell.openPluginRoute('community.api-studio');
        await apiStudio.waitForReady();
      });

      await step('configure local echo URL and Bearer token then send request', async () => {
        await apiStudio.setRequestUrl(echoServer.url);
        await apiStudio.configureBearerAuth(secretToken);
        await apiStudio.sendRequest();
        await apiStudio.expectResponseStatus(200);
      });

      await step(
        'verify server received real token while UI Actual Request redacts secret',
        async () => {
          expect(echoServer.getLastAuthorizationHeader()).toBe(`Bearer ${secretToken}`);
          await apiStudio.openActualRequestTab();
          const viewerText = await apiStudio.getResponseViewerText();
          expect(viewerText).not.toContain(secretToken);
          expect(viewerText).toMatch(/REDACTED|\*\*\*|•••/i);
        },
      );

      await captureThemes('api-studio-redacted-response');
    } finally {
      await echoServer.close();
    }
  });
});
