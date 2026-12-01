/**
 * @file 验证 Git 分支侧栏右键将当前分支合并到目标分支的双语交互与状态反馈。
 * @implementation 在隔离 Chromium 中挂载 GitBranchSidebar，覆盖右键菜单、确认弹窗、禁用条件及成功/冲突/脏工作树提示。
 * @updated 2026-12-02T01:28:30+08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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
  'GitBranchSidebar merges current branch into clicked local branch in zh-CN and en',
  { skip: !browserPath, timeout: 30_000 },
  async () => {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const compiled = await build({
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        loader: 'tsx',
        contents: `
          import React, { useState } from 'react';
          import { createRoot } from 'react-dom/client';
          import { GitBranchSidebar } from '@/features/git/git-history/git-branch-sidebar';
          import { uiI18n } from '@/i18n';

          const requests = [];
          const toasts = [];
          let refreshes = 0;
          let nextResult = { status: 'merged', stdout: '', stderr: '' };

          window.atelierGit = {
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
              requests,
              toasts,
              getRefreshes: () => refreshes,
              setNextResult: (res) => { nextResult = res; },
              setDetached,
              language: (value) => uiI18n.changeLanguage(value),
            };

            return (
              <GitBranchSidebar
                overview={baseOverview}
                tree={tree}
                onSelectHead={() => {}}
                onSelectBranch={() => {}}
                onRefreshAll={() => { refreshes += 1; }}
                showToast={(message, type, stderr) => {
                  toasts.push({ message, type: type ?? 'success', stderr: stderr ?? '' });
                }}
              />
            );
          }

          createRoot(document.getElementById('app')).render(<App />);
        `,
      },
      tsconfig: `${root}/tsconfig.json`,
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
      loader: { '.css': 'empty' },
    });

    const bundle = compiled.outputFiles[0]?.text;
    assert.ok(bundle);

    const browser = await chromium.launch({
      executablePath: browserPath,
      headless: true,
      args: ['--no-sandbox'],
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.setDefaultTimeout(5000);
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));
      await page.setContent('<!doctype html><html><body><div id="app"></div></body></html>');
      await page.addScriptTag({ content: bundle });
      await page.waitForFunction(() => Boolean((window as { fixture?: unknown }).fixture));

      // 1. 中文环境：右键 main，确认菜单项与弹窗文案，完成合并
      await page.evaluate(() =>
        (
          window as unknown as { fixture: { language: (v: string) => Promise<void> } }
        ).fixture.language('zh-CN'),
      );
      await page.locator('button[title="main"]').click({ button: 'right' });
      const zhMenuItem = page.getByRole('menuitem', { name: '将当前分支合并到此分支' });
      await zhMenuItem.waitFor({ state: 'visible' });
      assert.equal(await zhMenuItem.isEnabled(), true);
      await zhMenuItem.click();

      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible' });
      const zhDesc = await dialog.textContent();
      assert.ok(zhDesc?.includes('feat/a'));
      assert.ok(zhDesc?.includes('main'));
      await page.getByRole('button', { name: '确认合并' }).click();
      await dialog.waitFor({ state: 'hidden' });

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
      assert.deepEqual(afterFirst.requests[0], {
        cwd: '/tmp/repo',
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'feat/a' },
        targetBranch: 'main',
      });
      assert.equal(afterFirst.toasts[0]?.message, '已将 feat/a 合并到 main');
      assert.equal(afterFirst.refreshes, 1);

      // 2. 右键当前分支 feat/a 或 busy 工作树分支时，该菜单项禁用
      await page.locator('button[title="feat/a"]').click({ button: 'right' });
      assert.equal(
        await page.getByRole('menuitem', { name: '将当前分支合并到此分支' }).isDisabled(),
        true,
      );
      await page.keyboard.press('Escape');

      await page.locator('button[title="busy-branch"]').click({ button: 'right' });
      assert.equal(
        await page.getByRole('menuitem', { name: '将当前分支合并到此分支' }).isDisabled(),
        true,
      );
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

      await page.locator('button[title="main"]').click({ button: 'right' });
      const enMenuItem = page.getByRole('menuitem', {
        name: 'Merge current branch into this branch',
      });
      await enMenuItem.waitFor({ state: 'visible' });
      await enMenuItem.click();
      await page.getByRole('button', { name: 'Confirm merge' }).click();
      await dialog.waitFor({ state: 'hidden' });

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
      await page.locator('button[title="main"]').click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Merge current branch into this branch' }).click();
      await page.getByRole('button', { name: 'Confirm merge' }).click();
      await dialog.waitFor({ state: 'hidden' });

      // 4. 游离 HEAD 时禁用
      await page.evaluate(() => {
        (
          window as unknown as {
            fixture: { setDetached: (v: boolean) => void };
          }
        ).fixture.setDetached(true);
      });
      await page.locator('button[title="main"]').click({ button: 'right' });
      assert.equal(
        await page
          .getByRole('menuitem', { name: 'Merge current branch into this branch' })
          .isDisabled(),
        true,
      );

      const finalToasts = await page.evaluate(
        () =>
          (
            window as unknown as {
              fixture: { toasts: Array<{ message: string; type: string; stderr: string }> };
            }
          ).fixture.toasts,
      );
      assert.equal(finalToasts[1]?.type, 'error');
      assert.ok(finalToasts[1]?.message.includes('conflicts'));
      assert.equal(finalToasts[1]?.stderr, 'CONFLICT (content): shared.txt');
      assert.equal(finalToasts[2]?.type, 'error');
      assert.ok(finalToasts[2]?.message.includes('uncommitted changes'));
      assert.equal(finalToasts[2]?.stderr, '/tmp/main-wt');
      assert.deepEqual(pageErrors, []);
    } finally {
      await browser.close();
    }
  },
);
