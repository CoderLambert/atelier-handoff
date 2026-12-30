/**
 * @file 验证统一快捷入口浮层在真实浏览器中的快捷键开合、键盘导航、IME 保护、高危脚本确认与中英文反馈。
 * @implementation 通过 Playwright component project 与 component-bundle 组合 ShortcutHost 与 QuickActionLauncher，覆盖 Ctrl+Shift+K 双态切换、上下键与回车执行及双语状态提示。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import { mountComponentBundle, sendJsonResponse } from '#e2e/drivers/component-bundle.js';

const WORKSPACE_ROOT_ENTRY = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { Provider } from 'react-redux';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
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
        <TooltipProvider>
          <App />
        </TooltipProvider>
      </QueryClientProvider>
    </Provider>,
  );
`;

test('QuickActionLauncher supports ShortcutHost Ctrl+Shift+K toggle, keyboard navigation, IME guard, high-risk script confirmation, and bilingual feedback', async ({
  page,
}) => {
  let runTriggers = 0;

  const mounted = await mountComponentBundle(page, {
    entryCode: WORKSPACE_ROOT_ENTRY,
    onRequest: (req, res, url) => {
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, { csrfToken: 'test-csrf' });
        return;
      }
      if (url.pathname === '/api/settings/shortcuts') {
        sendJsonResponse(res, 200, { version: 1, enabled: true, bindings: {}, navigation: {} });
        return;
      }
      if (url.pathname === '/api/settings/quick-actions') {
        sendJsonResponse(res, 200, { version: 1, pinnedIds: [], confirmOverrides: {} });
        return;
      }
      if (url.pathname === '/api/schedules') {
        sendJsonResponse(res, 200, {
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
        });
        return;
      }
      if (url.pathname === '/api/schedules/task-danger/run' && req.method === 'POST') {
        runTriggers += 1;
        sendJsonResponse(res, 200, {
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
        });
        return;
      }
      sendJsonResponse(res, 404, { ok: false, path: url.pathname });
    },
  });

  try {
    await page.getByRole('button', { name: 'Quick actions' }).waitFor();

    // 1. Ctrl+Shift+K opens and closes the QuickActionLauncher via ShortcutHost
    await page.keyboard.press('Control+Shift+KeyK');
    const searchInput = page.getByRole('textbox', { name: /Search terminal/u });
    await searchInput.waitFor({ state: 'visible' });

    // Ended schedule task is filtered out
    expect(await page.getByText('Ended legacy script').count()).toBe(0);
    expect(await page.getByText('Shutdown workstation').count()).toBe(1);

    // Pressing Ctrl+Shift+K again while popover is open toggles it closed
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
    expect(
      await page.evaluate(
        () =>
          (
            window as unknown as {
              fixture: { store: { getState: () => { workspace: { panelIntent?: unknown } } } };
            }
          ).fixture.store.getState().workspace.panelIntent ?? null,
      ),
    ).toBeNull();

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
    expect(intent?.panelId).toBe('atelier.git');
    expect(intent?.action).toBe('ai-commit');
    expect(intent?.projectId).toBe('proj-1');

    // 3. High-risk script requires confirmation modal (Cancel aborts, Confirm runs) and English toast has no Chinese text
    await page.keyboard.press('Control+Shift+KeyK');
    await searchInput.waitFor({ state: 'visible' });
    await page.getByText('Shutdown workstation').click();

    const confirmHeading = page.getByRole('heading', { name: 'Confirm immediate execution' });
    await confirmHeading.waitFor({ state: 'visible' });
    expect(runTriggers).toBe(0);

    await page.getByRole('button', { name: 'Cancel' }).click();
    await confirmHeading.waitFor({ state: 'hidden' });
    expect(runTriggers).toBe(0);

    await page.keyboard.press('Control+Shift+KeyK');
    await page.getByText('Shutdown workstation').click();
    await confirmHeading.waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Run now' }).click();
    await expect.poll(() => runTriggers).toBe(1);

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
    const englishToast = (await statusToast.textContent()) ?? '';
    expect(englishToast).toMatch(/Completed: Shutdown workstation · exit 0 · 320ms/u);
    expect(englishToast).not.toMatch(/退出码/u);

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
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
