/**
 * @file 验证独立设置页的本机引擎、模型选择、保存、布局和诊断交互。
 * @implementation 通过 Playwright component project 与回环配置替身覆盖引擎启停、独立登录提示、模型列表与重试、 Magpie 开关的独立保存、失败恢复和草稿保留，以及目录切换、布局校验和诊断导出。
 * @updated 2027-01-01T16:18:00+08:00
 */
import { join } from 'node:path';
import type { GatewayModelCatalog } from '@shared/types';
import type { ConfigInfo } from '@/api/types';
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';

const initial: ConfigInfo = {
  config: {
    gateway: 'http://127.0.0.1:3001',
    managedGateway: true,
    model: 'saved-unavailable-model',
    maxTurns: 25,
    timeoutMs: 60000,
  },
  managedGateway: {
    externalGateway: 'http://127.0.0.1:3002',
    configPath: '/fixture/gateway/config.json',
    accountPresent: false,
  },
  capabilities: { commands: true },
  connection: { available: true, message: '本机连接正常。' },
};

const catalog = (external: boolean): GatewayModelCatalog => ({
  defaultModel: 'saved-unavailable-model',
  routesAvailable: true,
  models: [{ id: external ? 'only-b' : 'only-a', displayName: external ? 'Only B' : 'Only A' }],
  discovery: {
    routes: { status: 'ready', modelCount: 1 },
    codex: { status: 'skipped', reason: 'not-applicable', modelCount: 0 },
  },
});

const ENTRY_CODE = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import SettingsPage from '@features/inspector/settings/page';
  import { initialWorkspaceLayout } from '@shared/workspace/workspace-layout';
  import { initializeUiLanguage } from '@/i18n';
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  window.fixture = { exports: 0, exportResult: false, layout: undefined };
  window.atelierDesktopFiles = {
    async exportDiagnostics() {
      window.fixture.exports++;
      return window.fixture.exportResult;
    },
  };
  function App() {
    const [section, setSection] = useState('models');
    const [layout, setLayout] = useState(initialWorkspaceLayout);
    return (
      <SettingsPage
        section={section}
        onSectionChange={setSection}
        layout={{
          layout,
          pending: false,
          onApply(value) {
            setLayout(value);
            window.fixture.layout = value;
          },
        }}
      />
    );
  }
  await initializeUiLanguage();
  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </QueryClientProvider>,
  );
`;

test('settings page preserves drafts and manual models, isolates unsaved sources, and separates diagnostics', async ({
  page,
}) => {
  let current = initial;
  let failSave = true;
  let failCatalog = false;
  let saves = 0;
  let modelRequests = 0;
  let failMagpie = true;
  const magpiePatches: Partial<ConfigInfo['config']>[] = [];

  await page.setViewportSize({ width: 1440, height: 900 });

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh',
    entryCode: ENTRY_CODE,
    onRequest: async (req, res, url) => {
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, {
          ...current,
          csrfToken: 'fixture',
          cursor: 0,
          projects: [],
          sessions: [],
          runs: [],
          artifacts: [],
        });
        return;
      }
      if (url.pathname === '/api/config' && req.method === 'PATCH') {
        const config = (await readJsonBody(req)) as Partial<ConfigInfo['config']>;
        if (config.magpieEnabled !== undefined) {
          magpiePatches.push(config);
          if (failMagpie) {
            failMagpie = false;
            sendJsonResponse(res, 503, { error: { message: 'Magpie 设置保存失败。' } });
          } else {
            current = { ...current, config: { ...current.config, ...config } };
            sendJsonResponse(res, 200, current);
          }
          return;
        }
        saves++;
        if (failSave) {
          failSave = false;
          sendJsonResponse(res, 503, { error: { message: 'fixture 保存失败，请重试。' } });
        } else {
          current = { ...current, config: { ...current.config, ...config } };
          sendJsonResponse(res, 200, current);
        }
        return;
      }
      if (url.pathname === '/api/config') {
        sendJsonResponse(res, 200, current);
        return;
      }
      if (url.pathname.startsWith('/api/models')) {
        modelRequests++;
        if (failCatalog) {
          sendJsonResponse(res, 503, { error: { message: 'fixture 目录不可用。' } });
        } else {
          sendJsonResponse(res, 200, catalog(current.config.managedGateway === false));
        }
        return;
      }
      sendJsonResponse(res, 404, {});
    },
  });

  try {
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor();
    expect(await page.getByRole('dialog').count()).toBe(0);
    const picker = page.getByRole('combobox', { name: '默认模型', exact: true });
    await picker.click();
    await page.getByRole('option', { name: 'Only A', exact: true }).waitFor();
    expect(
      await page
        .getByRole('option', { name: 'saved-unavailable-model（当前设置）', exact: true })
        .count(),
    ).toBe(1);
    await page.keyboard.press('Escape');
    expect(current.config.model).toBe('saved-unavailable-model');

    await page.getByRole('button', { name: '手动输入模型名称', exact: true }).click();
    const manual = page.getByRole('textbox', { name: '模型名称', exact: true });
    await manual.fill('custom-manual');
    await page.getByRole('combobox', { name: '界面语言', exact: true }).click();
    await page.getByRole('option', { name: 'English', exact: true }).click();
    await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
    expect(await page.getByRole('textbox', { name: 'Model name', exact: true }).inputValue()).toBe(
      'custom-manual',
    );
    expect(await page.locator('html').getAttribute('lang')).toBe('en');
    expect(saves).toBe(0);

    await page.getByRole('combobox', { name: 'Display language', exact: true }).click();
    await page.getByRole('option', { name: '简体中文', exact: true }).click();
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor();
    expect(await manual.inputValue()).toBe('custom-manual');

    await page.getByRole('tab', { name: /提供商与账号/ }).click();
    const magpieSwitch = page.getByRole('switch', { name: '允许接入 Magpie' });
    expect(await magpieSwitch.isChecked()).toBe(false);
    await magpieSwitch.click();
    await page.getByText('请求未完成，请稍后重试。', { exact: true }).waitFor();
    expect(await magpieSwitch.isChecked()).toBe(false);
    await magpieSwitch.press('Space');
    await page.getByRole('switch', { name: '允许接入 Magpie', checked: true }).waitFor();
    await magpieSwitch.click();
    await page.getByRole('switch', { name: '允许接入 Magpie', checked: false }).waitFor();
    expect(magpiePatches).toEqual([
      { magpieEnabled: true },
      { magpieEnabled: true },
      { magpieEnabled: false },
    ]);

    await page.getByRole('tab', { name: '基础与执行', exact: true }).click();
    expect(await manual.inputValue()).toBe('custom-manual');
    expect(current.config.model).toBe('saved-unavailable-model');

    await page.getByRole('button', { name: '工作区布局', exact: true }).click();
    const navigation = page.getByRole('spinbutton', { name: '导航栏宽度', exact: true });
    await navigation.fill('999');
    expect(await page.getByRole('button', { name: '保存并应用', exact: true }).isDisabled()).toBe(
      true,
    );
    await navigation.fill('300');
    const rightToolWidth = page.getByRole('spinbutton', { name: '右侧工具宽度', exact: true });
    await rightToolWidth.fill('720');

    await page.getByRole('button', { name: '模型与网关', exact: true }).click();
    await page.getByRole('tab', { name: '基础与执行', exact: true }).click();
    expect(await manual.inputValue()).toBe('custom-manual');
    await page.getByRole('combobox', { name: '网关来源', exact: true }).click();
    await page.getByRole('option', { name: '外部网关', exact: true }).click();
    await page.getByText('网关来源尚未保存。', { exact: false }).waitFor();
    await page.getByRole('button', { name: '从模型列表选择', exact: true }).click();
    expect(await picker.isDisabled()).toBe(true);
    expect(await page.getByRole('button', { name: '刷新模型列表', exact: true }).isDisabled()).toBe(
      true,
    );
    expect(await page.getByRole('option', { name: 'Only A', exact: true }).count()).toBe(0);

    const requestsBeforeSave = modelRequests;
    await page.getByRole('button', { name: '手动输入模型名称', exact: true }).click();
    await manual.fill('bad model');
    await page.getByRole('button', { name: '保存设置', exact: true }).click();
    await page.getByText('模型名称须为 1–200 个字符，不能包含空白。', { exact: true }).waitFor();
    expect(saves).toBe(0);
    await manual.fill('custom-manual');
    await page.getByRole('button', { name: '保存设置', exact: true }).click();
    await page.getByText('请求未完成，请稍后重试。', { exact: true }).waitFor();
    expect(await manual.inputValue()).toBe('custom-manual');
    expect(modelRequests).toBe(requestsBeforeSave);

    await page.getByRole('button', { name: '保存设置', exact: true }).click();
    await page.getByText('设置已保存，网关可访问。', { exact: true }).waitFor();
    expect(saves).toBe(2);
    expect(current.config.model).toBe('custom-manual');
    expect(current.config.gateway).toBe('http://127.0.0.1:3002');

    await page.getByRole('button', { name: '从模型列表选择', exact: true }).click();
    await picker.click();
    await page.getByRole('option', { name: 'Only B', exact: true }).waitFor();
    expect(await page.getByRole('option', { name: 'Only A', exact: true }).count()).toBe(0);
    await page.getByRole('option', { name: 'Only B', exact: true }).click();

    failCatalog = true;
    await page.getByRole('button', { name: '刷新模型列表', exact: true }).click();
    await page.getByText('模型列表加载失败：', { exact: false }).waitFor();
    expect(await picker.textContent()).toBe('Only B');

    await page.getByRole('button', { name: '工作区布局', exact: true }).click();
    expect(await navigation.inputValue()).toBe('300');
    expect(await rightToolWidth.inputValue()).toBe('720');
    await page.getByRole('button', { name: '保存并应用', exact: true }).click();
    expect(await page.evaluate('window.fixture.layout.defaults.left')).toBe(300);
    expect(await page.evaluate('window.fixture.layout.recent.right')).toBe(720);

    await page.getByRole('button', { name: '恢复默认布局', exact: true }).click();
    expect(await navigation.inputValue()).toBe('232');
    expect(await rightToolWidth.inputValue()).toBe('640');
    expect(await page.evaluate('window.fixture.layout.defaults.left')).toBe(232);
    expect(await page.evaluate('window.fixture.layout.recent.right')).toBe(640);

    await page.getByRole('button', { name: '诊断', exact: true }).click();
    expect(await page.getByRole('button', { name: '保存设置', exact: true }).isVisible()).toBe(
      false,
    );
    await page.getByRole('button', { name: '导出诊断', exact: true }).click();
    await page.getByText('已取消导出。', { exact: true }).waitFor();
    await page.evaluate('window.fixture.exportResult = true');
    await page.getByRole('button', { name: '导出诊断', exact: true }).click();
    await page.getByText('诊断文件已保存。', { exact: true }).waitFor();
    expect(await page.evaluate('window.fixture.exports')).toBe(2);

    await page.getByRole('combobox', { name: '界面语言', exact: true }).click();
    await page.getByRole('option', { name: 'English', exact: true }).click();
    await page.getByText('Diagnostic file saved.', { exact: true }).waitFor();

    await page.reload();
    await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
    expect(await page.locator('html').getAttribute('lang')).toBe('en');
    expect(
      await page.getByRole('combobox', { name: 'Display language', exact: true }).textContent(),
    ).toBe('English');
    expect(saves).toBe(2);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});

test('local engines are checked on demand and recover from failed changes in both languages', async ({
  page,
  mountBundle,
}) => {
  let checks = 0;
  let enabled = true;
  const actions: unknown[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const reply = (json: unknown, status = 200) => route.fulfill({ json, status });
    if (path === '/api/bootstrap') return reply({ csrfToken: 'token' });
    if (path === '/api/config') return reply(initial);
    if (path.startsWith('/api/models')) return reply(catalog(false));
    if (path !== '/api/interop/local') return reply({});
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      actions.push(body);
      if (actions.length === 1) return reply({}, 503);
      enabled = body.action === 'enable';
    } else checks++;
    return reply({
      engines: [
        {
          engine: 'codex',
          source: 'automatic',
          installed: true,
          enabled,
          available: enabled,
          models: enabled ? ['gpt-5.4'] : [],
          loginPending: false,
          canLogin: false,
        },
        {
          engine: 'acp',
          source: 'automatic',
          installed: false,
          enabled: false,
          available: false,
          models: [],
          loginPending: false,
          canLogin: false,
          reason: 'missing_cli',
        },
        {
          engine: 'opencode',
          source: 'automatic',
          installed: true,
          enabled: true,
          available: true,
          models: ['provider/a', 'provider/b', 'provider/c', 'provider/d', 'provider/e'],
          loginPending: false,
          canLogin: false,
        },
        {
          engine: 'pi',
          source: 'automatic',
          installed: true,
          enabled: true,
          available: false,
          models: [],
          reason: 'login_required',
          loginPending: false,
          canLogin: false,
        },
      ],
    });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await mountBundle({
    entryCode: ENTRY_CODE,
    htmlLang: 'zh',
    bodyHtml: '<div id="app" class="flex h-screen flex-col"></div>',
  });
  if (process.env.ATELIER_SELECTOR_CSS)
    await page.addStyleTag({ path: process.env.ATELIER_SELECTOR_CSS });
  const screenshot = async (name: string) => {
    const dir = process.env.ATELIER_SELECTOR_EVIDENCE;
    if (dir) await page.screenshot({ path: join(dir, name + '.png') });
  };
  await page.evaluate("document.documentElement.dataset.theme='classic'");
  const nav = page.getByRole('button', { name: '本机引擎', exact: true });
  await expect(nav).toBeVisible();
  expect(checks).toBe(0);
  await nav.click();
  await expect(page.getByText('可用 · gpt-5.4')).toBeVisible();
  await expect(page.getByText(/请安装 GitHub Copilot CLI/)).toBeVisible();
  await expect(page.getByRole('button', { name: '在浏览器中登录' })).toHaveCount(0);
  await expect(page.getByText(/Copilot 使用独立的 HOME/)).toBeVisible();
  await expect(page.getByText('请在 Pi CLI 中登录，然后重新检测。')).toBeVisible();
  await page.getByText('可用 · 5 个模型').click();
  await expect(page.getByText('provider/e')).toBeVisible();
  await page.getByText('可用 · 5 个模型').click();
  await expect(page.getByText(/可能执行其中的凭据命令/)).toBeVisible();
  await expect(page.getByText(/有可用模型不代表已登录/)).toBeVisible();
  await screenshot('06-settings');
  const disable = page
    .getByRole('group', { name: 'Codex' })
    .getByRole('button', { name: '停用', exact: true });
  await disable.click();
  await expect(page.getByText(/操作未确认/)).toBeVisible();
  await page.getByRole('button', { name: '重新检测' }).click();
  await expect(disable).toBeEnabled();
  await disable.click();
  await expect(page.getByText('未启用此引擎。')).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate("document.documentElement.dataset.theme='midnight'");
  await page.getByRole('combobox', { name: '界面语言', exact: true }).click();
  await page.getByRole('option', { name: 'English', exact: true }).click();
  await expect(page.getByText('This engine is disabled.')).toBeVisible();
  await expect(page.getByText('Sign in with the Pi CLI, then check again.')).toBeVisible();
  await expect(page.getByText(/may run credential commands/)).toBeVisible();
  await expect(page.getByText(/Available models do not confirm sign-in/)).toBeVisible();
  await screenshot('07-settings');
  await page.getByRole('button', { name: 'Enable', exact: true }).click();
  await expect(page.getByText('Ready · gpt-5.4')).toBeVisible();
  expect(actions).toEqual(
    ['disable', 'disable', 'enable'].map((action) => ({ engine: 'codex', action })),
  );
  expect(checks).toBe(2);
});
