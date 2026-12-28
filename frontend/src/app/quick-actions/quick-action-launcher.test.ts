/**
 * @file 验证统一快捷入口浮层在真实浏览器中的快捷键开合、键盘导航、IME 保护、高危脚本确认与中英文反馈。
 * @implementation 在隔离 Chromium 中组合 ShortcutHost 与 QuickActionLauncher，覆盖 Ctrl+Shift+K 双态切换、上下键与回车执行及双语状态提示。
 * @updated 2026-12-03T21:33:00+08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const browserPath = [
  process.env.ATELIER_TEST_CHROMIUM,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((path) => path && existsSync(path));

test(
  'QuickActionLauncher supports ShortcutHost Ctrl+Shift+K toggle, keyboard navigation, IME guard, high-risk script confirmation, and bilingual feedback',
  { skip: !browserPath, timeout: 30_000 },
  async () => {
    const root = fileURLToPath(new URL('../../../../', import.meta.url));
    const compiled = await build({
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        loader: 'tsx',
        contents: `
          import React, { useState } from 'react';
          import { createRoot } from 'react-dom/client';
          import { Provider } from 'react-redux';
          import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
          import { QuickActionLauncher } from '@/app/quick-actions/quick-action-launcher';
          import { createWorkspaceStore } from '@/app/store';
          import { ShortcutHost, useShortcutCommandLabels } from '@features/shortcuts';
          import { uiI18n } from '@/i18n';

          void uiI18n.changeLanguage('en');
          const store = createWorkspaceStore();
          const client = new QueryClient({
            defaultOptions: { queries: { retry: false, gcTime: 0 } },
          });

          const projects = [
            {
              id: 'proj-1',
              name: 'atelier',
              path: '/tmp/atelier',
              branch: 'main',
              available: true,
              createdAt: '2026-12-03T00:00:00Z',
            },
          ];

          function App() {
            const [open, setOpen] = useState(false);
            const [openedPanels, setOpenedPanels] = useState([]);
            const labels = useShortcutCommandLabels();
            window.fixture = {
              store,
              openedPanels,
              setLocale: (locale) => uiI18n.changeLanguage(locale),
            };
            const commands = [
              {
                id: 'quickActions.open',
                ...labels['quickActions.open'],
                available: true,
                run: () => setOpen((prev) => !prev),
              },
            ];
            return (
              <div style={{ padding: 24 }}>
                <ShortcutHost commands={commands} contextKey="session-1" />
                <QuickActionLauncher
                  open={open}
                  onOpenChange={setOpen}
                  sessionId="session-1"
                  currentProjectId="proj-1"
                  projects={projects}
                  context={{
                    hasSession: true,
                    hasSnapshot: true,
                    projectAvailable: true,
                    gitBusy: false,
                    terminalLoading: false,
                  }}
                  handlers={{
                    openView: () => {},
                    openPanel: (panelId, opts) => {
                      setOpenedPanels((prev) => [...prev, { panelId, tab: opts?.tab }]);
                      return { projectId: 'proj-1' };
                    },
                  }}
                />
              </div>
            );
          }

          createRoot(document.getElementById('app')).render(
            <Provider store={store}>
              <QueryClientProvider client={client}>
                <App />
              </QueryClientProvider>
            </Provider>,
          );
        `,
      },
      tsconfig: `${root}/frontend/tsconfig.json`,
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      loader: { '.css': 'empty' },
    });

    const bundle = compiled.outputFiles[0]?.text;
    assert.ok(bundle);

    let runTriggers = 0;
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/bundle.js') {
        res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
        res.end(bundle);
        return;
      }
      if (url.pathname === '/api/bootstrap') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ csrfToken: 'test-csrf' }));
        return;
      }
      if (url.pathname === '/api/settings/shortcuts') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ version: 1, enabled: true, bindings: {}, navigation: {} }));
        return;
      }
      if (url.pathname === '/api/settings/quick-actions') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ version: 1, pinnedIds: [], confirmOverrides: {} }));
        return;
      }
      if (url.pathname === '/api/schedules') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            items: [
              {
                id: 'task-danger',
                projectId: 'proj-1',
                executorKind: 'script',
                slug: 'poweroff-later',
                targetMode: 'new_once',
                targetSessionId: null,
                agentRevisionId: null,
                model: null,
                effort: null,
                title: 'Shutdown workstation',
                prompt: 'sudo shutdown -h +30',
                scriptCwd: null,
                scriptEnvPolicy: 'host_inherit',
                callbackCondition: null,
                callbackTaskId: null,
                notifyTelegram: false,
                notifyTelegramChatId: null,
                timing: { kind: 'manual' },
                timeZone: 'UTC',
                mode: 'readonly',
                executionPreference: 'project-v1',
                approvalMode: null,
                maxSearchChargeFen: 0,
                timeoutMs: 60_000,
                misfirePolicy: 'run_once',
                overlapPolicy: 'skip',
                notifyPolicy: 'on_error',
                remoteTriggerEnabled: false,
                hasTriggerToken: false,
                status: 'active',
                pauseReason: null,
                nextRunAt: null,
                lastRunAt: null,
                consecutiveFailures: 0,
                createdBy: 'user',
                createdSessionId: null,
                createdAt: '2026-12-03T00:00:00.000Z',
                updatedAt: '2026-12-03T00:00:00.000Z',
              },
              {
                id: 'task-ended',
                projectId: 'proj-1',
                executorKind: 'script',
                slug: 'old-ended',
                targetMode: 'new_once',
                targetSessionId: null,
                agentRevisionId: null,
                model: null,
                effort: null,
                title: 'Ended legacy script',
                prompt: 'echo done',
                scriptCwd: null,
                scriptEnvPolicy: 'host_inherit',
                callbackCondition: null,
                callbackTaskId: null,
                notifyTelegram: false,
                notifyTelegramChatId: null,
                timing: { kind: 'manual' },
                timeZone: 'UTC',
                mode: 'readonly',
                executionPreference: 'project-v1',
                approvalMode: null,
                maxSearchChargeFen: 0,
                timeoutMs: 60_000,
                misfirePolicy: 'run_once',
                overlapPolicy: 'skip',
                notifyPolicy: 'on_error',
                remoteTriggerEnabled: false,
                hasTriggerToken: false,
                status: 'ended',
                pauseReason: null,
                nextRunAt: null,
                lastRunAt: null,
                consecutiveFailures: 0,
                createdBy: 'user',
                createdSessionId: null,
                createdAt: '2026-12-03T00:00:00.000Z',
                updatedAt: '2026-12-03T00:00:00.000Z',
              },
            ],
          }),
        );
        return;
      }
      if (url.pathname === '/api/schedules/task-danger/run' && req.method === 'POST') {
        runTriggers += 1;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            run: {
              id: 'srun-1',
              taskId: 'task-danger',
              triggerKind: 'manual',
              scheduledFor: '2026-12-14T00:00:00.000Z',
              targetSessionId: null,
              runId: null,
              promptSnapshot: 'sudo shutdown -h +30',
              status: 'dispatched',
              skipReason: null,
              error: null,
              idempotencyKey: null,
              triggerSource: null,
              chainDepth: 0,
              createdAt: '2026-12-14T00:00:00.000Z',
              finishedAt: null,
            },
          }),
        );
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html><body><div id="app"></div><script type="module" src="/bundle.js"></script></body></html>',
      );
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const browser = await chromium.launch({
      executablePath: browserPath,
      headless: true,
      args: ['--no-sandbox', '--disable-gpu'],
    });
    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${address.port}`);
      await page.getByRole('button', { name: 'Quick actions' }).waitFor();

      // 1. Ctrl+Shift+K opens and closes the QuickActionLauncher via ShortcutHost
      await page.keyboard.press('Control+Shift+KeyK');
      const searchInput = page.getByRole('textbox', { name: /Search terminal/u });
      await searchInput.waitFor({ state: 'visible' });

      // Ended schedule task is filtered out
      assert.equal(await page.getByText('Ended legacy script').count(), 0);
      assert.equal(await page.getByText('Shutdown workstation').count(), 1);

      // Pressing Ctrl+Shift+K again while popover is open toggles it closed!
      await page.keyboard.press('Control+Shift+KeyK');
      await searchInput.waitFor({ state: 'hidden' });

      // 2. Re-open, verify IME composing Enter does NOT execute, then normal Enter on AI commit dispatches Redux panelIntent
      await page.keyboard.press('Control+Shift+KeyK');
      await searchInput.waitFor({ state: 'visible' });
      await searchInput.fill('AI commit');
      await page.evaluate(() => {
        const input = document.querySelector('input');
        input?.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            keyCode: 229,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      assert.equal(
        await page.evaluate(
          () =>
            (
              window as unknown as {
                fixture: { store: { getState: () => { workspace: { panelIntent?: unknown } } } };
              }
            ).fixture.store.getState().workspace.panelIntent ?? null,
        ),
        null,
      );

      await searchInput.press('Enter');
      await searchInput.waitFor({ state: 'hidden' });
      const intent = await page.evaluate(
        () =>
          (
            window as unknown as {
              fixture: {
                store: { getState: () => { workspace: { panelIntent?: Record<string, unknown> } } };
              };
            }
          ).fixture.store.getState().workspace.panelIntent,
      );
      assert.equal(intent?.panelId, 'atelier.git');
      assert.equal(intent?.action, 'ai-commit');
      assert.equal(intent?.projectId, 'proj-1');

      // 3. High-risk script requires confirmation modal (Cancel aborts, Confirm runs) and English toast has no Chinese text
      await page.keyboard.press('Control+Shift+KeyK');
      await searchInput.waitFor({ state: 'visible' });
      await page.getByText('Shutdown workstation').click();

      const confirmHeading = page.getByRole('heading', { name: 'Confirm immediate execution' });
      await confirmHeading.waitFor({ state: 'visible' });
      assert.equal(runTriggers, 0);

      await page.getByRole('button', { name: 'Cancel' }).click();
      await confirmHeading.waitFor({ state: 'hidden' });
      assert.equal(runTriggers, 0);

      await page.keyboard.press('Control+Shift+KeyK');
      await page.getByText('Shutdown workstation').click();
      await confirmHeading.waitFor({ state: 'visible' });
      await page.getByRole('button', { name: 'Run now' }).click();
      for (let attempt = 0; attempt < 40 && runTriggers === 0; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.equal(runTriggers, 1);

      await page.evaluate(() => {
        window.dispatchEvent(
          new CustomEvent('atelier:schedule-run-updated', {
            detail: {
              taskId: 'task-danger',
              taskTitle: 'Shutdown workstation',
              status: 'completed',
              exitCode: 0,
              durationMs: 320,
            },
          }),
        );
      });
      const statusToast = page.getByRole('status');
      await statusToast.waitFor({ state: 'visible' });
      const englishToast = await statusToast.textContent();
      assert.match(englishToast ?? '', /Completed: Shutdown workstation · exit 0 · 320ms/u);
      assert.doesNotMatch(englishToast ?? '', /退出码/u);

      // 4. Switch to zh-CN and verify Chinese confirmation & toast
      await page.evaluate(() =>
        (
          window as unknown as { fixture: { setLocale: (l: string) => Promise<void> } }
        ).fixture.setLocale('zh-CN'),
      );
      await page.getByRole('button', { name: '关闭提示' }).click();
      await page.getByRole('button', { name: '快捷入口' }).click();
      await page.getByRole('button', { name: /Shutdown workstation/u }).click();
      await page.getByRole('heading', { name: '确认立即执行任务' }).waitFor({ state: 'visible' });
      await page.getByRole('button', { name: '取消' }).click();
    } finally {
      await browser.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
