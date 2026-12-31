/**
 * @file 验证 Git 分支侧栏右键合并与斜杠分组文件夹交互（Playwright L2 组件层）。
 * @implementation 复用 Playwright component fixture 挂载 GitBranchSidebar（包裹 QueryClientProvider 与 TooltipProvider），覆盖双语右键合并、冲突/脏工作树提示、紧凑分支浏览、树状缩进与跨斜杠搜索高亮。
 * @updated 2027-01-01T00:48:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT } from '#e2e/drivers/component-bundle.js';

const MERGE_ENTRY_CODE = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { GitBranchSidebar } from '@features/git/history/branch-sidebar';
  import { uiI18n } from '@/i18n';

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const requests = [];
  const toasts = [];
  const selections = [];
  const checkouts = [];
  let refreshes = 0;
  let nextResult = { status: 'merged', stdout: '', stderr: '' };

  window.atelierGit = {
    async checkoutBranch(cwd, target) {
      checkouts.push(target);
      return { success: true };
    },
    async mergeBranch(request) {
      requests.push(request);
      return nextResult;
    },
  };

  const baseOverview = {
    worktrees: [
      { id: 'wt-a', path: '/tmp/repo', branch: 'feat/a', head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', scope: 'project', state: 'ready', locked: false },
      { id: 'wt-busy', path: '/tmp/repo-busy', branch: 'busy-branch', head: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', scope: 'managed', state: 'busy', locked: false },
    ],
    branches: [
      { kind: 'local', name: 'feat/a', oid: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', worktreeId: 'wt-a' },
      { kind: 'local', name: 'main', oid: 'cccccccccccccccccccccccccccccccccccccccc' },
      { kind: 'local', name: 'busy-branch', oid: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', worktreeId: 'wt-busy' },
    ],
  };

  function App() {
    const [detached, setDetached] = useState(false);
    const tree = detached
      ? { ...baseOverview.worktrees[0], branch: null }
      : baseOverview.worktrees[0];

    window.fixture = {
      requests, selections, checkouts,
      toasts,
      getRefreshes: () => refreshes,
      setNextResult: (res) => { nextResult = res; },
      setDetached,
      language: (value) => uiI18n.changeLanguage(value),
    };

    return (
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <GitBranchSidebar
            projectId="proj-1"
            overview={baseOverview}
            tree={tree}
            onSelectHead={() => {}}
            onSelectBranch={(branch) => selections.push(branch.name)}
            onRefreshAll={() => { refreshes += 1; }}
            showToast={(message, type, stderr) => {
              toasts.push({ message, type: type ?? 'success', stderr: stderr ?? '' });
            }}
          />
        </TooltipProvider>
      </QueryClientProvider>
    );
  }

  createRoot(document.getElementById('app')).render(<App />);
`;

const FOLDER_ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { GitBranchSidebar } from '@features/git/history/branch-sidebar';

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  queryClient.setQueryData(['git','proj-1','live','tags','wt-main'],[
    {name:'v7.3-release',oid:'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',annotated:false},
  ]);
  const overview = {
    worktrees: [
      { id: 'wt-main', path: '/tmp/repo', branch: 'main', head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', scope: 'project', state: 'ready', locked: false },
    ],
    branches: [
      { kind: 'local', name: 'main', oid: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', worktreeId: 'wt-main' },
      { kind: 'local', name: 'feat/x/feat/chat-json', oid: 'cccccccccccccccccccccccccccccccccccccccc' },
      { kind: 'local', name: 'feat/chat-json', oid: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
      { kind: 'remote', name: 'origin/feat/chat-json', oid: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    ],
  };

  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <GitBranchSidebar
          projectId="proj-1"
          overview={overview}
          tree={overview.worktrees[0]}
          onSelectHead={() => {}}
          onSelectBranch={() => {}}
        />
      </TooltipProvider>
    </QueryClientProvider>,
  );
`;

test('GitBranchSidebar merges current branch into clicked local branch in zh-CN and en', async ({
  page,
  mountBundle,
}) => {
  const mounted = await mountBundle({
    entryCode: MERGE_ENTRY_CODE,
  });
  await page.waitForFunction(() => Boolean((window as { fixture?: unknown }).fixture));

  const mainBranchBtn = page.locator('.git-branch-item-btn', { hasText: /^main$/ });
  const featABranchBtn = page.locator('.git-branch-item-btn', { hasText: 'feat/a' });
  const busyBranchBtn = page.locator('.git-branch-item-btn', { hasText: 'busy-branch' });

  // 1. 中文环境：右键 main，确认菜单项与弹窗文案，完成合并
  await page.evaluate(() =>
    (window as unknown as { fixture: { language: (v: string) => Promise<void> } }).fixture.language(
      'zh-CN',
    ),
  );
  await mainBranchBtn.click({ button: 'right' });
  const zhMenuItem = page.getByRole('menuitem', { name: '将当前分支合并到此分支' });
  await expect(zhMenuItem).toBeVisible();
  await expect(zhMenuItem).toBeEnabled();
  await zhMenuItem.click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('feat/a');
  await expect(dialog).toContainText('main');
  await page.getByRole('button', { name: '确认合并' }).click();
  await expect(dialog).toBeHidden();

  const afterFirst = await page.evaluate(() => {
    const f = (
      window as unknown as {
        fixture: {
          requests: unknown[];
          toasts: Array<{ message: string; type: string; stderr: string }>;
          getRefreshes: () => number;
        };
      }
    ).fixture;
    return { requests: f.requests, toasts: f.toasts, refreshes: f.getRefreshes() };
  });
  expect(afterFirst.requests[0]).toEqual({
    cwd: '/tmp/repo',
    direction: 'currentIntoTarget',
    source: { kind: 'local', name: 'feat/a' },
    targetBranch: 'main',
  });
  expect(afterFirst.toasts[0]?.message).toBe('已将 feat/a 合并到 main');
  expect(afterFirst.refreshes).toBe(1);

  // 2. 右键当前分支 feat/a 或 busy 工作树分支时，该菜单项禁用
  await featABranchBtn.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: '将当前分支合并到此分支' })).toBeDisabled();
  await page.keyboard.press('Escape');

  await busyBranchBtn.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: '将当前分支合并到此分支' })).toBeDisabled();
  await page.keyboard.press('Escape');

  // 3. 英文环境 + 冲突与脏工作树错误提示
  await page.evaluate(async () => {
    const f = (
      window as unknown as {
        fixture: {
          language: (v: string) => Promise<void>;
          setNextResult: (res: unknown) => void;
        };
      }
    ).fixture;
    await f.language('en');
    f.setNextResult({
      status: 'conflicts',
      stdout: '',
      stderr: 'CONFLICT (content): shared.txt',
    });
  });

  await mainBranchBtn.click({ button: 'right' });
  const enMenuItem = page.getByRole('menuitem', {
    name: 'Merge current branch into this branch',
  });
  await expect(enMenuItem).toBeVisible();
  await enMenuItem.click();
  await page.getByRole('button', { name: 'Confirm merge' }).click();
  await expect(dialog).toBeHidden();

  await page.evaluate(() => {
    (
      window as unknown as {
        fixture: { setNextResult: (res: unknown) => void };
      }
    ).fixture.setNextResult({
      status: 'targetWorktreeDirty',
      stdout: '',
      stderr: '/tmp/main-wt',
    });
  });
  await mainBranchBtn.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Merge current branch into this branch' }).click();
  await page.getByRole('button', { name: 'Confirm merge' }).click();
  await expect(dialog).toBeHidden();

  // 4. 游离 HEAD 时禁用
  await page.evaluate(() => {
    (
      window as unknown as {
        fixture: { setDetached: (v: boolean) => void };
      }
    ).fixture.setDetached(true);
  });
  await mainBranchBtn.click({ button: 'right' });
  await expect(
    page.getByRole('menuitem', { name: 'Merge current branch into this branch' }),
  ).toBeDisabled();

  const finalToasts = await page.evaluate(
    () =>
      (
        window as unknown as {
          fixture: { toasts: Array<{ message: string; type: string; stderr: string }> };
        }
      ).fixture.toasts,
  );
  expect(finalToasts[1]?.type).toBe('error');
  expect(finalToasts[1]?.message).toContain('conflicts');
  expect(finalToasts[1]?.stderr).toBe('CONFLICT (content): shared.txt');
  expect(finalToasts[2]?.type).toBe('error');
  expect(finalToasts[2]?.message).toContain('uncommitted changes');
  expect(finalToasts[2]?.stderr).toBe('/tmp/main-wt');
  expect(mounted.pageErrors).toEqual([]);
});

test('GitBranchSidebar renders indented slash folders, toggles collapse, and highlights cross-slash search', async ({
  page,
  mountBundle,
}) => {
  const stylesDir = path.join(FRONTEND_ROOT, 'src', 'features', 'git', 'styles');
  const css = [
    readFileSync(path.join(stylesDir, 'board.css'), 'utf8'),
    readFileSync(path.join(stylesDir, 'files.css'), 'utf8'),
    readFileSync(path.join(stylesDir, 'history.css'), 'utf8'),
    readFileSync(path.join(stylesDir, 'overlays.css'), 'utf8'),
  ].join('\n');

  await mountBundle({
    entryCode: FOLDER_ENTRY_CODE,
    headHtml: `<style>${css}</style>`,
  });

  await expect(page.locator('.git-branch-folder-btn')).toHaveCount(0);
  await expect(page.locator('.git-branch-item-btn')).toHaveCount(3);
  await expect(page.locator('.git-head-badge')).toHaveCount(1);
  const longBranch = page.getByRole('button', { name: 'feat/x/feat/chat-json', exact: true });
  await expect(longBranch.locator('.git-branch-prefix')).toHaveText(/^feat/);
  await expect(longBranch.locator('.git-branch-suffix')).toHaveText(/chat-json$/);
  await longBranch.hover();
  await expect(page.locator('.git-branch-hover-card')).toContainText('feat/x/feat/chat-json');
  await expect(page.getByRole('tooltip')).toHaveCount(1);
  await page.getByRole('button', { name: /树形|tree view/i }).click();
  const localFeatFolder = page
    .locator('.git-branch-folder-btn')
    .filter({ hasText: /^feat/ })
    .first();
  const localFeatItem = localFeatFolder.locator('..');
  const chatJsonLeaf = localFeatItem
    .locator('ul.git-branch-folder-children button')
    .filter({ hasText: 'chat-json' })
    .first();
  await expect(chatJsonLeaf).toBeVisible();

  const indent = await localFeatItem
    .locator('ul.git-branch-folder-children')
    .first()
    .evaluate((el) => {
      const s = getComputedStyle(el);
      return { marginLeft: s.marginLeft, paddingLeft: s.paddingLeft };
    });
  expect(indent.marginLeft).toBe('14px');
  expect(indent.paddingLeft).toBe('6px');

  await localFeatFolder.click();
  await expect(chatJsonLeaf).toBeHidden();

  await page.locator('button[aria-label*="筛选"], button[aria-label*="Filter"]').first().click();
  const searchInput = page.locator('input[type="text"], input[type="search"]').first();
  await searchInput.fill('feat/chat');
  await expect(chatJsonLeaf).toBeVisible();

  await expect(localFeatFolder.locator('mark.git-match-highlight')).toHaveText('feat');
  await expect(chatJsonLeaf.locator('mark.git-match-highlight')).toHaveText('chat');

  await expect(localFeatFolder).toHaveAttribute('aria-disabled', 'true');
  const lockedCursor = await localFeatFolder.evaluate((el) => getComputedStyle(el).cursor);
  expect(lockedCursor).toBe('default');

  await localFeatFolder.click({ force: true });
  await searchInput.fill('');
  await expect(chatJsonLeaf).toBeHidden();
  await expect(localFeatFolder).not.toHaveAttribute('aria-disabled', 'true');
});

test('single click browses history, double click invokes explicit branch checkout', async ({
  page,
  mountBundle,
}) => {
  const mounted = await mountBundle({ entryCode: MERGE_ENTRY_CODE });
  const main = page.locator('.git-branch-item-btn', { hasText: /^main$/ });
  await main.click();
  const events = () =>
    page.evaluate(() => {
      const { selections, checkouts } = (
        window as typeof window & { fixture: { selections: string[]; checkouts: string[] } }
      ).fixture;
      return { selections, checkouts };
    });
  expect(await events()).toEqual({ selections: ['main'], checkouts: [] });
  await main.dblclick();
  expect((await events()).checkouts).toEqual(['main']);
  expect(mounted.pageErrors).toEqual([]);
});

test('GitBranchSidebar keeps matching tags available when no branches match the query', async ({
  page,
  mountBundle,
}) => {
  await mountBundle({ entryCode: FOLDER_ENTRY_CODE });
  const tag = page.getByRole('button', { name: /^v7.3-release/ });
  await expect(tag).toBeVisible();
  await page.getByRole('button', { name: /筛选分支|Filter branches/ }).click();
  await page.getByRole('textbox').fill('v7.3');
  await expect(page.locator('.git-branch-item-btn')).toHaveCount(0);
  await expect(tag).toBeVisible({ timeout: 3000 });
});
