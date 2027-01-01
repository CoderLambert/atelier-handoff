/**
 * @file 验证三段式 ActivityRail 双语义高亮与「设置 → 工作台插件」管理页交互。
 * @implementation 通过 Playwright component project 与回环服务测试主视图 aria-current vs 右侧工具 aria-pressed 语义隔离、设置页插件开关实时联动左栏、核心模块锁定、409 二次确认弹窗及 Orca 卡片本机安装预览。
 * @updated 2027-01-01T02:14:31+08:00
 */
import {
  applyPluginPreferencePatch,
  defaultPluginPreferences,
  pluginPreferencePatchSchema,
  type PluginPreferencePatch,
  type PluginPreferences,
} from '@shared/plugins';
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';

const ENTRY_CODE = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { ActivityRail } from '@/app/workspace/activity-rail';
  import { useWorkbenchPlugins } from '@/app/plugins';
  import SettingsPage from '@features/inspector/settings/page';
  import { initialWorkspaceLayout } from '@shared/workspace/workspace-layout';
  import { initializeUiLanguage } from '@/i18n';

  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  window.atelierDesktop = {};

  function Harness() {
    const [activeNav, setActiveNav] = useState('chat');
    const [openPanelId, setOpenPanelId] = useState('atelier.git');
    const [section, setSection] = useState('plugins');
    const { railGroups } = useWorkbenchPlugins();

    return (
      <div style={{ display: 'flex', height: '420px' }}>
        <ActivityRail
          activeNav={activeNav}
          openPanelId={openPanelId}
          hasSessionContext={true}
          railGroups={railGroups}
          needsAttentionCount={3}
          onSelectNav={(id) => setActiveNav(id)}
          onToggleToolPanel={(panelId) =>
            setOpenPanelId((prev) => (prev === panelId ? undefined : panelId))
          }
          onOpenSearch={() => {}}
          onOpenSettings={() => setActiveNav('settings')}
        />
        <div style={{ flex: 1, overflow: 'auto' }}>
          <SettingsPage
            section={section}
            onSectionChange={setSection}
            layout={{ layout: initialWorkspaceLayout, pending: false, onApply() {} }}
          />
        </div>
      </div>
    );
  }

  await initializeUiLanguage();
  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <Harness />
      </TooltipProvider>
    </QueryClientProvider>,
  );
`;

test('three-group ActivityRail isolates main-view aria-current from right-panel aria-pressed and syncs live with PluginSettingsPanel toggles and 409 confirmation dialog', async ({
  page,
}) => {
  let preferences: PluginPreferences = defaultPluginPreferences;
  const patches: PluginPreferencePatch[] = [];

  await page.setViewportSize({ width: 1280, height: 800 });

  const mounted = await mountComponentBundle(page, {
    entryCode: ENTRY_CODE,
    onRequest: async (req, res, url) => {
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, {
          csrfToken: 'test-csrf',
          cursor: 1,
          projects: [],
          sessions: [],
          runs: [],
          artifacts: [],
          config: {
            gateway: 'http://127.0.0.1:3001',
            managedGateway: false,
            model: 'claude-sonnet',
            maxTurns: 20,
            timeoutMs: 60_000,
          },
          capabilities: { commands: true, nativeExecution: true, sideChat: true },
          connection: { available: true, message: 'ok' },
          pluginPreferences: preferences,
          installedPlugins: [],
        });
        return;
      }
      if (url.pathname === '/api/plugins/external/preview' && req.method === 'POST') {
        expect(await readJsonBody(req)).toEqual({ source: 'local:orca/draw' });
        sendJsonResponse(res, 404, {
          error: { code: 'ORCA_PACKAGE_NOT_FOUND', message: 'Missing package' },
        });
        return;
      }
      if (url.pathname === '/api/schedules') {
        sendJsonResponse(res, 200, { items: [] });
        return;
      }
      if (url.pathname === '/api/settings/build-info') {
        sendJsonResponse(res, 200, { version: '0.1.0-test', commit: 'abc1234' });
        return;
      }
      if (url.pathname === '/api/settings/plugins' && req.method === 'GET') {
        sendJsonResponse(res, 200, { preferences, installed: [] });
        return;
      }
      if (url.pathname === '/api/settings/plugins' && req.method === 'PATCH') {
        const body = await readJsonBody(req);
        const patch = pluginPreferencePatchSchema.parse(body);
        patches.push(patch);
        if (patch.pluginId === 'atelier.terminal' && patch.enabled === false && !patch.confirm) {
          sendJsonResponse(res, 409, {
            error: {
              code: 'CONFIRMATION_REQUIRED',
              message: '2 active terminals require confirmation.',
            },
          });
          return;
        }
        preferences = applyPluginPreferencePatch(preferences, patch);
        sendJsonResponse(res, 200, {
          preferences,
          pluginId: patch.pluginId,
          enabled: patch.enabled,
          projectId: patch.projectId ?? null,
        });
        return;
      }
      sendJsonResponse(res, 404, {});
    },
  });

  try {
    const chatRailBtn = page.locator('button[data-plugin-id="atelier.chat"]');
    const gitRailBtn = page.locator('button[data-plugin-id="atelier.git"]');
    await chatRailBtn.waitFor();
    expect(await chatRailBtn.getAttribute('aria-current')).toBe('page');
    expect(await gitRailBtn.getAttribute('aria-pressed')).toBe('true');
    expect(await gitRailBtn.getAttribute('aria-current')).toBeNull();

    const chatSwitch = page.locator('[data-plugin-card="atelier.chat"] [role="switch"]');
    expect(await chatSwitch.isDisabled()).toBe(true);

    const browserRailBtn = page.locator('button[data-plugin-id="atelier.browser"]');
    expect(await browserRailBtn.count()).toBe(1);
    const browserSwitch = page.locator('[data-plugin-card="atelier.browser"] [role="switch"]');
    await browserSwitch.click();
    await page.waitForFunction(
      () => !document.querySelector('button[data-plugin-id="atelier.browser"]'),
    );

    const terminalSwitch = page.locator('[data-plugin-card="atelier.terminal"] [role="switch"]');
    await terminalSwitch.click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.waitFor();
    expect(await page.locator('button[data-plugin-id="atelier.terminal"]').count()).toBe(1);

    await dialog.locator('[data-plugin-confirm="true"]').click();
    await page.waitForFunction(
      () => !document.querySelector('button[data-plugin-id="atelier.terminal"]'),
    );
    expect(patches.some((p) => p.pluginId === 'atelier.terminal' && p.confirm === true)).toBe(true);
    await expect(page.locator('[data-orca-plugin]')).toHaveCount(3);
    await page.locator('[data-install-orca-plugin="orca.excalidraw"]').click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading')).toContainText('Excalidraw');
    await expect(dialog.getByRole('tablist')).toHaveCount(0);
    await expect(dialog.getByRole('alert')).toContainText(
      'node --import tsx scripts/orca/build.mts',
    );
    await expect(dialog.locator('[data-single-confirm-install]')).toBeDisabled();
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
