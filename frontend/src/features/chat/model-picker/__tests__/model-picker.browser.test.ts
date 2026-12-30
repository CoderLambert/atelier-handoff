/**
 * @file 验证模型菜单的降级提示、刷新和来源切换。
 * @implementation 通过 Playwright component project 与回环目录替身检查弹层内推理深度、手动 ID、显式刷新及迟到响应隔离，不调用模型。
 * @updated 2026-12-30T23:59:00+08:00
 */
import type { ServerResponse } from 'node:http';
import type { GatewayModelCatalog } from '@shared/types';
import { expect, test } from '#e2e/component-fixtures.js';
import { mountComponentBundle, sendJsonResponse } from '#e2e/drivers/component-bundle.js';

const config = (gateway: string) => ({
  config: { gateway, model: 'workspace-default', maxTurns: 1, timeoutMs: 1000 },
  capabilities: { commands: true },
  connection: { available: true, message: 'fixture' },
});

const sourceA: GatewayModelCatalog = {
  defaultModel: 'workspace-default',
  routesAvailable: true,
  models: [
    { id: 'workspace-default' },
    {
      id: 'shared',
      displayName: 'Shared A',
      provider: 'chatgpt-plan',
      effort: 'high',
      supportedEfforts: ['low', 'high'],
      serviceTier: 'priority',
    },
    { id: 'only-a', displayName: 'Only A' },
  ],
  discovery: {
    routes: { status: 'ready', modelCount: 2 },
    codex: { status: 'unavailable', reason: 'timeout', modelCount: 0 },
  },
};

const sourceB: GatewayModelCatalog = {
  defaultModel: 'workspace-default',
  routesAvailable: true,
  models: [{ id: 'only-b', displayName: 'Only B' }],
  discovery: {
    routes: { status: 'ready', modelCount: 1 },
    codex: { status: 'ready', modelCount: 1 },
  },
};

const ENTRY_CODE = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { ModelPicker } from '@features/chat/model-picker/model-picker';
  import { settingsKeys } from '@/use-query/settings/keys';

  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  window.fixture = {
    switchSource() {
      client.setQueryData(settingsKeys.config, ${JSON.stringify(config('http://127.0.0.1:3002'))});
    },
  };

  function App() {
    const [model, setModel] = useState('saved-manual-id');
    const [effort, setEffort] = useState('low');
    return (
      <>
        <ModelPicker
          compact
          model={model}
          effort={effort}
          defaultModel="workspace-default"
          disabled={false}
          onModelChange={setModel}
          onEffortChange={setEffort}
        />
        <output id="selection">{model}:{effort}</output>
      </>
    );
  }

  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </QueryClientProvider>,
  );
`;

test('model picker exposes degraded discovery, preserves manual IDs and isolates refreshed sources', async ({
  page,
}) => {
  let source = sourceA;
  let hold = false;
  let heldResponse: ServerResponse | undefined;
  const requests: string[] = [];

  await page.setViewportSize({ width: 1280, height: 800 });

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh',
    bodyHtml: '<main style="padding:100px"><div id="app"></div></main>',
    entryCode: ENTRY_CODE,
    onRequest: (_req, res, url) => {
      const reqPath = `${url.pathname}${url.search}`;
      if (url.pathname === '/api/config') {
        sendJsonResponse(res, 200, config('http://127.0.0.1:3001'));
        return;
      }
      if (url.pathname === '/api/models') {
        requests.push(reqPath);
        if (hold) {
          res.setHeader('Content-Type', 'application/json');
          heldResponse = res;
          return;
        }
        sendJsonResponse(res, 200, source);
        return;
      }
      sendJsonResponse(res, 404, { error: { message: `Unexpected ${reqPath}` } });
    },
    onBeforeClose: () => {
      heldResponse?.end();
    },
  });

  try {
    const settings = page.getByRole('button', {
      name: '模型与推理深度',
      exact: true,
    });
    await settings.waitFor();
    await settings.click();
    await page.getByText('可用模型', { exact: true }).waitFor();
    const effort = page.getByRole('radiogroup', {
      name: '选择推理深度',
      exact: true,
    });
    await effort.waitFor();
    await page
      .getByText('补充模型列表暂不可用，仍可选择已显示的模型或手动输入 ID。', { exact: true })
      .waitFor();
    expect(await page.getByRole('option', { name: /saved-manual-id/ }).count()).toBe(1);
    expect(await page.locator('#selection').textContent()).toBe('saved-manual-id:low');

    await page.getByRole('option', { name: /Shared A/ }).click();
    expect(await page.locator('#selection').textContent()).toBe('shared:low');

    await settings.click();
    const fixedGroup = page.getByRole('radiogroup', {
      name: '选择推理深度',
      exact: true,
    });
    await fixedGroup.waitFor();
    expect(await fixedGroup.getAttribute('aria-disabled')).toBe('true');
    expect(
      await fixedGroup.getByRole('radio', { name: '高', exact: true }).getAttribute('aria-checked'),
    ).toBe('true');

    await page.getByRole('button', { name: '手动输入模型 ID', exact: true }).click();
    const input = page.getByRole('textbox', { name: '模型 ID', exact: true });
    await input.fill('custom-manual');
    await page.getByRole('button', { name: '使用此模型', exact: true }).click();
    expect(await page.locator('#selection').textContent()).toBe('custom-manual:low');

    await settings.click();
    await page
      .getByRole('radiogroup', { name: '选择推理深度', exact: true })
      .getByRole('radio', { name: '中', exact: true })
      .click();
    expect(await page.locator('#selection').textContent()).toBe('custom-manual:medium');

    if ((await settings.getAttribute('aria-expanded')) !== 'true') await settings.click();
    await page
      .getByRole('radiogroup', { name: '选择推理深度', exact: true })
      .getByRole('radio', { name: '低', exact: true })
      .click();
    expect(await page.locator('#selection').textContent()).toBe('custom-manual:low');

    if ((await settings.getAttribute('aria-expanded')) !== 'true') await settings.click();
    await Promise.all([
      page.waitForRequest((request) => request.url().includes('/api/models?refresh=1')),
      page.getByRole('button', { name: '刷新模型列表', exact: true }).click(),
    ]);
    expect(requests.some((request) => request.includes('refresh=1'))).toBe(true);
    await page.getByRole('option', { name: /Only A/ }).waitFor();

    hold = true;
    const refreshBefore = requests.filter((request) => request.includes('refresh=1')).length;
    await page.getByRole('button', { name: '刷新模型列表', exact: true }).click();
    await expect
      .poll(() => requests.filter((request) => request.includes('refresh=1')).length)
      .toBeGreaterThan(refreshBefore);

    source = sourceB;
    hold = false;
    await page.evaluate('window.fixture.switchSource()');
    await page.getByRole('option', { name: /Only B/ }).waitFor();
    heldResponse?.end(JSON.stringify(sourceA));
    expect(await page.getByRole('option', { name: /Only A/ }).count()).toBe(0);
    expect(await page.getByRole('option', { name: /custom-manual/ }).count()).toBe(1);
    expect(await page.locator('#selection').textContent()).toBe('custom-manual:low');
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
