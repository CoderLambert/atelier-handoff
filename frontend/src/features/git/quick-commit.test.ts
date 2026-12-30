/**
 * @file 验证 Git 快速提交弹窗与非阻塞 AI 自动生成提交的双语交互。
 * @implementation 在隔离 Chromium 中挂载 GitFilesView，覆盖拆分按钮、未暂存切换、留空自动生成进度与取消及失败保留草稿。
 * @updated 2026-12-02T01:46:00+08:00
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
  'GitFilesView quick AI commit supports include-unstaged toggle, empty-message background auto-commit, cancel, and draft retention',
  { skip: !browserPath, timeout: 30_000 },
  async () => {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const compiled = await build({
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        loader: 'tsx',
        contents: `
          import React from 'react';
          import { createRoot } from 'react-dom/client';
          import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
              <App />
            </QueryClientProvider>,
          );
        `,
      },
      tsconfig: `${root}/tsconfig.json`,
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      loader: { '.css': 'empty' },
    });

    const bundle = compiled.outputFiles[0]?.text;
    assert.ok(bundle);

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

    const server = createServer((req, res) => {
      void (async () => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname === '/bundle.js') {
          res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
          res.end(bundle);
          return;
        }
        if (url.pathname === '/') {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end(
            '<!doctype html><html><body><div id="app"></div><script type="module" src="/bundle.js"></script></body></html>',
          );
          return;
        }
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const payload = chunks.length
          ? (JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>)
          : {};

        if (url.pathname === '/api/bootstrap') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ csrfToken: 'fixture' }));
          return;
        }
        if (url.pathname.endsWith('/status')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              files: [
                { path: 'a.ts', index: '.', worktree: 'M', kind: 'tracked' },
                { path: 'b.ts', index: '?', worktree: '?', kind: 'untracked' },
              ],
              ignored: [],
              rebuildable: [],
            }),
          );
          return;
        }
        if (url.pathname.endsWith('/commit-plan-pending')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ items: [] }));
          return;
        }
        if (url.pathname.endsWith('/diff')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ text: '+hello\n', binary: false }));
          return;
        }
        if (url.pathname.endsWith('/commit-summary')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              branch: 'feat/builtin-anthropic-bridge',
              staged: { fileCount: 0, added: 0, removed: 0 },
              all: { fileCount: 2, added: 953, removed: 24 },
            }),
          );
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
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              version,
              branch: 'feat/builtin-anthropic-bridge',
              files: [{ path: 'a.ts', added: 953, removed: 24 }],
              fileCount: 2,
              added: 953,
              removed: 24,
              suggestion: payload.generate
                ? { title: 'feat: auto generated commit', body: '' }
                : null,
              partial: false,
            }),
          );
          return;
        }
        if (url.pathname.endsWith('/commit')) {
          commitCalls.push(payload);
          if (failNextCommit) {
            failNextCommit = false;
            res.writeHead(409, { 'content-type': 'application/json' });
            res.end(
              JSON.stringify({ error: { code: 'GIT_COMMIT_IDENTITY', message: 'No ident' } }),
            );
            return;
          }
          res.writeHead(201, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ oid }));
          return;
        }
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end('{}');
      })();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');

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

      await page.goto(`http://127.0.0.1:${address.port}/`);
      await page.waitForFunction(() => Boolean((window as { fixture?: unknown }).fixture));

      // 1. 中文环境：点击 AI 提交打开快速提交弹窗
      await page.evaluate(() =>
        (
          window as unknown as { fixture: { language: (v: string) => Promise<void> } }
        ).fixture.language('zh-CN'),
      );
      await page.getByRole('button', { name: 'AI 提交' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible' });
      const zhSummary = await dialog.textContent();
      assert.ok(zhSummary?.includes('feat/builtin-anthropic-bridge'));
      assert.ok(zhSummary?.includes('+953'));
      assert.ok(zhSummary?.includes('24'));

      // 取消勾选「包含未暂存的改动」后因暂存区为空，提交按钮禁用并提示
      const checkbox = dialog.getByRole('checkbox', { name: '包含未暂存的改动' });
      assert.equal(await checkbox.isChecked(), true);
      await checkbox.uncheck();
      assert.equal(await dialog.getByRole('button', { name: '提交' }).isDisabled(), true);
      await checkbox.check();
      assert.equal(await dialog.getByRole('button', { name: '提交' }).isEnabled(), true);

      // 2. 留空按 Enter：弹窗立即关闭，工具栏显示非阻塞「正在生成提交信息…」，支持中途取消
      await dialog.getByRole('textbox').press('Enter');
      await dialog.waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: '正在生成提交信息…' }).waitFor({ state: 'visible' });

      await page.getByRole('button', { name: '更多提交方式' }).click();
      await page.getByRole('menuitem', { name: '取消生成提交信息' }).click();
      await page.getByRole('button', { name: 'AI 提交' }).waitFor({ state: 'visible' });
      await draftAborted;

      // 3. 英文环境：留空提交并在后台完成 AI 生成与自动提交
      await page.evaluate(() =>
        (
          window as unknown as { fixture: { language: (v: string) => Promise<void> } }
        ).fixture.language('en'),
      );
      await page.getByRole('button', { name: 'AI commit' }).click();
      await dialog.waitFor({ state: 'visible' });
      await dialog.getByRole('button', { name: 'Commit' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await page
        .getByRole('button', { name: 'Generating commit message…' })
        .waitFor({ state: 'visible' });

      await waitForHeldDraft();
      assert.ok(holdDraft);
      const releaseDraft: () => void = holdDraft;
      releaseDraft();
      await page.getByRole('button', { name: 'AI commit' }).waitFor({ state: 'visible' });

      assert.equal(commitCalls.length, 1);
      assert.deepEqual(commitCalls[0], {
        title: 'feat: auto generated commit',
        body: '',
        version,
        includeUnstaged: true,
      });

      // 4. 手写提交失败时保留用户输入
      failNextCommit = true;
      await page.getByRole('button', { name: 'AI commit' }).click();
      await dialog.waitFor({ state: 'visible' });
      await dialog.getByRole('textbox').fill('fix: keep user draft');
      await dialog.getByRole('button', { name: 'Commit' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: 'AI commit' }).waitFor({ state: 'visible' });

      await page.getByRole('button', { name: 'AI commit' }).click();
      await dialog.waitFor({ state: 'visible' });
      assert.equal(await dialog.getByRole('textbox').inputValue(), 'fix: keep user draft');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await dialog.waitFor({ state: 'hidden' });

      // 5. 下拉菜单仍可进入多提交计划与手动提交
      await page.getByRole('button', { name: 'More commit options' }).click();
      await page.getByRole('menuitem', { name: 'AI commit plan…' }).waitFor({ state: 'visible' });
      await page.getByRole('menuitem', { name: 'Manual commit…' }).waitFor({ state: 'visible' });
      await page.keyboard.press('Escape');

      const toasts = await page.evaluate(
        () =>
          (
            window as unknown as {
              fixture: { toasts: Array<{ message: string; type: string }> };
            }
          ).fixture.toasts,
      );
      assert.equal(toasts[0]?.type, 'success');
      assert.ok(toasts[0]?.message.includes('feat: auto generated commit'));
      assert.equal(toasts[1]?.type, 'error');
      assert.equal(draftCalls.length, 3);
      assert.deepEqual(pageErrors, []);
    } finally {
      await browser.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
