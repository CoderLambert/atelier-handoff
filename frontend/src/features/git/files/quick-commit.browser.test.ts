/**
 * @file 验证 Git 快速提交弹窗与非阻塞 AI 自动生成提交的双语交互（Playwright L2 组件层）。
 * @implementation 复用 Playwright component fixture 挂载 GitFilesView（包裹 TooltipProvider），覆盖拆分按钮、未暂存切换、留空自动生成进度与取消及失败保留草稿。
 * @updated 2026-12-30T23:28:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import { readJsonBody, sendJsonResponse } from '#e2e/drivers/component-bundle.js';

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { GitFilesView } from '@features/git/views';
  import { uiI18n } from '@/i18n';

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const toasts = [];
  const tree = {
    id: '11111111-1111-4111-8111-111111111111',
    path: '/tmp/repo',
    branch: 'feat/builtin-anthropic-bridge',
    head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    scope: 'project',
    state: 'ready',
    locked: false,
  };

  function App() {
    window.fixture = {
      toasts,
      language: (value) => uiI18n.changeLanguage(value),
    };
    return (
      <GitFilesView
        projectId="project-1"
        tree={tree}
        onOpenFile={() => {}}
        busy={false}
        onBusy={() => {}}
        showToast={(message, type, stderr) => {
          toasts.push({ message, type: type ?? 'success', stderr: stderr ?? '' });
        }}
      />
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

test('GitFilesView quick AI commit supports include-unstaged toggle, empty-message background auto-commit, cancel, and draft retention', async ({
  page,
  mountBundle,
}) => {
  const draftCalls: Array<Record<string, unknown>> = [];
  const commitCalls: Array<Record<string, unknown>> = [];
  let holdDraft: (() => void) | null = null;
  let notifyDraftHeld: (() => void) | null = null;
  const waitForHeldDraft = () =>
    new Promise<void>((resolve) => {
      if (holdDraft) resolve();
      else notifyDraftHeld = resolve;
    });
  let resolveAborted: (() => void) | null = null;
  const draftAborted = new Promise<void>((resolve) => {
    resolveAborted = resolve;
  });
  let failNextCommit = false;
  const version = 'b'.repeat(64);
  const oid = 'c'.repeat(40);

  const mounted = await mountBundle({
    entryCode: ENTRY_CODE,
    async onRequest(req, res, url) {
      const payload = await readJsonBody(req);
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, { csrfToken: 'fixture' });
        return;
      }
      if (url.pathname.endsWith('/status')) {
        sendJsonResponse(res, 200, {
          files: [
            { path: 'a.ts', index: '.', worktree: 'M', kind: 'tracked' },
            { path: 'b.ts', index: '?', worktree: '?', kind: 'untracked' },
          ],
          ignored: [],
          rebuildable: [],
        });
        return;
      }
      if (url.pathname.endsWith('/commit-plan-pending')) {
        sendJsonResponse(res, 200, { items: [] });
        return;
      }
      if (url.pathname.endsWith('/diff')) {
        sendJsonResponse(res, 200, { text: '+hello\n', binary: false });
        return;
      }
      if (url.pathname.endsWith('/commit-summary')) {
        sendJsonResponse(res, 200, {
          branch: 'feat/builtin-anthropic-bridge',
          staged: { fileCount: 0, added: 0, removed: 0 },
          all: { fileCount: 2, added: 953, removed: 24 },
        });
        return;
      }
      if (url.pathname.endsWith('/commit-draft')) {
        draftCalls.push(payload);
        if (payload.generate) {
          await new Promise<void>((resolve) => {
            holdDraft = () => {
              holdDraft = null;
              resolve();
            };
            notifyDraftHeld?.();
            notifyDraftHeld = null;
            res.once('close', () => {
              if (!res.writableEnded) {
                holdDraft = null;
                resolveAborted?.();
                resolve();
              }
            });
          });
          if (res.destroyed || res.writableEnded) return;
        }
        sendJsonResponse(res, 200, {
          version,
          branch: 'feat/builtin-anthropic-bridge',
          files: [{ path: 'a.ts', added: 953, removed: 24 }],
          fileCount: 2,
          added: 953,
          removed: 24,
          suggestion: payload.generate ? { title: 'feat: auto generated commit', body: '' } : null,
          partial: false,
        });
        return;
      }
      if (url.pathname.endsWith('/commit')) {
        commitCalls.push(payload);
        if (failNextCommit) {
          failNextCommit = false;
          sendJsonResponse(res, 409, {
            error: { code: 'GIT_COMMIT_IDENTITY', message: 'No ident' },
          });
          return;
        }
        sendJsonResponse(res, 201, { oid });
        return;
      }
      sendJsonResponse(res, 404, {});
    },
  });

  await page.waitForFunction(() => Boolean((window as { fixture?: unknown }).fixture));

  // 1. 中文环境：点击 AI 提交打开快速提交弹窗
  await page.evaluate(() =>
    (window as unknown as { fixture: { language: (v: string) => Promise<void> } }).fixture.language(
      'zh-CN',
    ),
  );
  await page.getByRole('button', { name: 'AI 提交' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('feat/builtin-anthropic-bridge');
  await expect(dialog).toContainText('+953');
  await expect(dialog).toContainText('24');

  const checkbox = dialog.getByRole('checkbox', { name: '包含未暂存的改动' });
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();
  await expect(dialog.getByRole('button', { name: '提交' })).toBeDisabled();
  await checkbox.check();
  await expect(dialog.getByRole('button', { name: '提交' })).toBeEnabled();

  // 2. 留空按 Enter：弹窗立即关闭，工具栏显示非阻塞「正在生成提交信息…」，支持中途取消
  await dialog.getByRole('textbox').press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '正在生成提交信息…' })).toBeVisible();

  await page.getByRole('button', { name: '更多提交方式' }).click();
  await page.getByRole('menuitem', { name: '取消生成提交信息' }).click();
  await expect(page.getByRole('button', { name: 'AI 提交' })).toBeVisible();
  await draftAborted;

  // 3. 英文环境：留空提交并在后台完成 AI 生成与自动提交
  await page.evaluate(() =>
    (window as unknown as { fixture: { language: (v: string) => Promise<void> } }).fixture.language(
      'en',
    ),
  );
  await page.getByRole('button', { name: 'AI commit' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Commit' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Generating commit message…' })).toBeVisible();

  await waitForHeldDraft();
  expect(holdDraft).not.toBeNull();
  const releaseDraft = holdDraft as (() => void) | null;
  if (releaseDraft) {
    releaseDraft();
  }
  await expect(page.getByRole('button', { name: 'AI commit' })).toBeVisible();

  expect(commitCalls).toHaveLength(1);
  expect(commitCalls[0]).toEqual({
    title: 'feat: auto generated commit',
    body: '',
    version,
    includeUnstaged: true,
  });

  // 4. 手写提交失败时保留用户输入
  failNextCommit = true;
  await page.getByRole('button', { name: 'AI commit' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox').fill('fix: keep user draft');
  await dialog.getByRole('button', { name: 'Commit' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'AI commit' })).toBeVisible();

  await page.getByRole('button', { name: 'AI commit' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveValue('fix: keep user draft');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  // 5. 下拉菜单仍可进入多提交计划与手动提交
  await page.getByRole('button', { name: 'More commit options' }).click();
  await expect(page.getByRole('menuitem', { name: 'AI commit plan…' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Manual commit…' })).toBeVisible();
  await page.keyboard.press('Escape');

  const toasts = await page.evaluate(
    () =>
      (
        window as unknown as {
          fixture: { toasts: Array<{ message: string; type: string }> };
        }
      ).fixture.toasts,
  );
  expect(toasts[0]?.type).toBe('success');
  expect(toasts[0]?.message).toContain('feat: auto generated commit');
  expect(toasts[1]?.type).toBe('error');
  expect(draftCalls).toHaveLength(3);
  expect(mounted.pageErrors).toEqual([]);
});
