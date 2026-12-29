/**
 * @file 提供无环回虚拟域名 Playwright 页面挂载与本地测试服务转发助手。
 * @implementation 通过 page.route 拦截 http://atelier.test/** 并在 Node 侧转发至本机测试 HTTP 服务，避免受限沙盒 Chromium 阻止 127.0.0.1 环回访问，同时保留完整 HTTP、Origin、Hash 与延迟响应语义。
 * @updated 2026-12-29T02:04:00-08:00
 */
import type { Page } from 'playwright-core';

export const VIRTUAL_TEST_ORIGIN = 'http://atelier.test';

export async function routeLocalServerToVirtualOrigin(
  page: Page,
  serverPort: number,
  origin: string = VIRTUAL_TEST_ORIGIN,
): Promise<string> {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  const localBase = `http://127.0.0.1:${serverPort}`;

  await page.route(`${normalizedOrigin}/**`, async (route) => {
    const request = route.request();
    const targetUrl = request.url().replace(normalizedOrigin, localBase);
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(request.headers())) {
      const lower = key.toLowerCase();
      if (lower === 'host' || lower === 'connection' || lower === 'content-length') continue;
      headers[key] = value;
    }
    const body = request.postDataBuffer();
    try {
      const response = await fetch(targetUrl, {
        method: request.method(),
        headers,
        ...(body ? { body: new Uint8Array(body) } : {}),
        redirect: 'manual',
      });
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'transfer-encoding') return;
        responseHeaders[key] = value;
      });
      const payload = Buffer.from(await response.arrayBuffer());
      await route.fulfill({
        status: response.status,
        headers: responseHeaders,
        body: payload,
      });
    } catch {
      await route.abort();
    }
  });

  return normalizedOrigin;
}
