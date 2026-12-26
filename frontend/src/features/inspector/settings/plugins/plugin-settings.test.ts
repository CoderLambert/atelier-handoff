/**
 * @file 验证三段式 ActivityRail 双语义高亮与「设置 → 工作台插件」管理页交互。
 * @implementation 在隔离 Chromium 与回环服务中测试主视图 aria-current vs 右侧工具 aria-pressed 语义隔离、设置页插件开关实时联动左栏、核心模块锁定及 409 CONFIRMATION_REQUIRED 二次确认弹窗。
 * @updated 2026-12-25T18:38:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import {
  applyPluginPreferencePatch,
  defaultPluginPreferences,
  pluginPreferencePatchSchema,
  type PluginPreferencePatch,
  type PluginPreferences,
} from '@shared/plugins';

const browserPath = [
  process.env.ATELIER_TEST_CHROMIUM,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((path) => path && existsSync(path));

test(
  'three-group ActivityRail isolates main-view aria-current from right-panel aria-pressed and syncs live with PluginSettingsPanel toggles and 409 confirmation dialog',
  { skip: !browserPath, timeout: 30_000 },
  async () => {
    const repoRoot = fileURLToPath(new URL('../../../../../../', import.meta.url));
    const frontendRoot = resolve(repoRoot, 'frontend');
    const compiled = await build({
      absWorkingDir: frontendRoot,
      stdin: {
        resolveDir: frontendRoot,
        loader: 'tsx',
        contents: `
          import React, { useState } from 'react';
          import { createRoot } from 'react-dom/client';
          import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
              <Harness />
            </QueryClientProvider>
          );
        `,
      },
      tsconfig: resolve(repoRoot, 'frontend/tsconfig.json'),
      alias: {
        'monaco-vim': resolve(repoRoot, 'node_modules/monaco-vim/dist/index.mjs'),
        'monaco-editor/esm/vs/editor/editor.api': resolve(
          repoRoot,
          'node_modules/monaco-editor/esm/vs/editor/editor.api.js',
        ),
        'monaco-editor/esm/vs/editor/common/commands/shiftCommand': resolve(
          repoRoot,
          'node_modules/monaco-editor/esm/vs/editor/common/commands/shiftCommand.js',
        ),
      },
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      loader: { '.css': 'empty' },
    });

    const bundle = compiled.outputFiles[0]?.text;
    assert.ok(bundle);

    let preferences: PluginPreferences = defaultPluginPreferences;
    const patches: PluginPreferencePatch[] = [];

    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/bundle.js') {
        res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
        res.end(bundle);
        return;
      }
      if (url.pathname === '/api/bootstrap') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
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
          }),
        );
        return;
      }
      if (url.pathname === '/api/schedules') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ items: [] }));
        return;
      }
      if (url.pathname === '/api/settings/build-info') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ version: '0.1.0-test', commit: 'abc1234' }));
        return;
      }
      if (url.pathname === '/api/settings/plugins' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ preferences, installed: [] }));
        return;
      }
      if (url.pathname === '/api/settings/plugins' && req.method === 'PATCH') {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const patch = pluginPreferencePatchSchema.parse(
            JSON.parse(Buffer.concat(chunks).toString('utf8')),
          );
          patches.push(patch);
          if (patch.pluginId === 'atelier.terminal' && patch.enabled === false && !patch.confirm) {
            res.writeHead(409, { 'content-type': 'application/json' });
            res.end(
              JSON.stringify({
                error: {
                  code: 'CONFIRMATION_REQUIRED',
                  message: '2 active terminals require confirmation.',
                },
              }),
            );
            return;
          }
          preferences = applyPluginPreferencePatch(preferences, patch);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              preferences,
              pluginId: patch.pluginId,
              enabled: patch.enabled,
              projectId: patch.projectId ?? null,
            }),
          );
        });
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><div id="app"></div><script type="module" src="/bundle.js"></script>',
      );
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const browser = await chromium.launch({ executablePath: browserPath, headless: true });

    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.setDefaultTimeout(4_000);
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.stack ?? err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') pageErrors.push(`console.error: ${msg.text()}`);
      });
      await page.goto(`http://127.0.0.1:${address.port}/`);
      if (pageErrors.length > 0) throw new Error(pageErrors.join('\n'));

      // 1. Verify dual-semantic ARIA isolation on ActivityRail:
      // Chat has aria-current="page" while Git tool simultaneously has aria-pressed="true" (and NO aria-current)
      const chatRailBtn = page.locator('button[data-plugin-id="atelier.chat"]');
      const gitRailBtn = page.locator('button[data-plugin-id="atelier.git"]');
      await chatRailBtn.waitFor();
      assert.equal(await chatRailBtn.getAttribute('aria-current'), 'page');
      assert.equal(await gitRailBtn.getAttribute('aria-pressed'), 'true');
      assert.equal(await gitRailBtn.getAttribute('aria-current'), null);

      // 2. Core plugin switch is disabled/locked
      const chatSwitch = page.locator('[data-plugin-card="atelier.chat"] [role="switch"]');
      assert.equal(await chatSwitch.isDisabled(), true);

      // 3. Disabling atelier.browser removes its button from ActivityRail immediately
      const browserRailBtn = page.locator('button[data-plugin-id="atelier.browser"]');
      assert.equal(await browserRailBtn.count(), 1);
      const browserSwitch = page.locator('[data-plugin-card="atelier.browser"] [role="switch"]');
      await browserSwitch.click();
      await page.waitForFunction(
        () => !document.querySelector('button[data-plugin-id="atelier.browser"]'),
      );

      // 4. Disabling atelier.terminal hits 409 CONFIRMATION_REQUIRED -> opens Dialog -> confirm sends confirm: true
      const terminalSwitch = page.locator('[data-plugin-card="atelier.terminal"] [role="switch"]');
      await terminalSwitch.click();
      const dialog = page.locator('[role="dialog"]');
      await dialog.waitFor();
      // Terminal button is still on the rail until user confirms
      assert.equal(await page.locator('button[data-plugin-id="atelier.terminal"]').count(), 1);

      await dialog.locator('[data-plugin-confirm="true"]').click();
      await page.waitForFunction(
        () => !document.querySelector('button[data-plugin-id="atelier.terminal"]'),
      );
      assert.equal(
        patches.some((p) => p.pluginId === 'atelier.terminal' && p.confirm === true),
        true,
      );
    } finally {
      await browser.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
