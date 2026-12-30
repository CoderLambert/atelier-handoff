/**
 * @file 验证 community.api-studio 插件真实本地 HTTP 出站请求与响应视图密钥脱敏展示。
 * @implementation 复用隔离运行时提供的本地 mockGateway /e2e/echo 接口，通过 API Studio 配置 Bearer 密钥发起真实请求，断言服务端收到真实令牌且 UI Actual Request 视图已完成脱敏。
 * @updated 2026-12-30T23:10:00+08:00
 */
import { expect, test } from '#e2e/fixtures.js';

test.describe('API Studio outbound request and secret redaction', () => {
  test('sends request to local mock HTTP endpoint and redacts Bearer secret in UI', async ({
    runtime,
    seedProject,
    seedPlugin,
    hostShell,
    apiStudio,
    step,
    captureThemes,
  }) => {
    const secretToken = 'sk-e2e-top-secret-bearer-token-987654321';
    const echoUrl = `${runtime.mockGateway.origin}/e2e/echo?case=bearer-redaction`;

    await step('seed isolated project and install api-studio plugin', async () => {
      await seedProject();
      const response = await seedPlugin('api-studio');
      expect(response.installed.id).toBe('community.api-studio');
    });

    await step('open API Studio route surface', async () => {
      await hostShell.openPluginRoute('community.api-studio');
      await apiStudio.waitForReady();
    });

    await step('configure local mock echo URL and Bearer token then send request', async () => {
      runtime.mockGateway.clearRequests();
      await apiStudio.setRequestUrl(echoUrl);
      await apiStudio.configureBearerAuth(secretToken);
      await apiStudio.sendRequest();
      await apiStudio.expectResponseStatus(200);
    });

    await step(
      'verify server received real token while UI Actual Request redacts secret',
      async () => {
        const echoRequest = runtime.mockGateway.requests.find((req) =>
          req.url.startsWith('/e2e/echo'),
        );
        expect(echoRequest).toBeDefined();
        expect(echoRequest?.headers.authorization).toBe(`Bearer ${secretToken}`);

        await apiStudio.openActualRequestTab();
        const viewerText = await apiStudio.getResponseViewerText();
        expect(viewerText).not.toContain(secretToken);
        expect(viewerText).toMatch(/REDACTED|\*\*\*|•••/i);
      },
    );

    await captureThemes('api-studio-redacted-response');
  });
});
