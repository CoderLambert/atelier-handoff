/**
 * @file 验证 Git 提交文件摘要、完整审查与返回位置。
 * @implementation 用真实 React Query 和组件、回环 HTTP 替身检验按需请求、快捷键、审阅、重命名、二进制、请求竞态与失败重试。
 * @updated 2027-01-01T00:52:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT, readJsonBody, sendJsonResponse } from '#e2e/drivers/component-bundle.js';

const entryCode = `
  import React, {useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
  import {TooltipProvider} from '@components/ui/tooltip';
  import {dispatchKeyScopes} from '@features/shortcuts';
  import {GitCommitDetailPane} from '@features/git/history/commit-detail-pane';
  import {uiI18n} from '@/i18n';
  const client = new QueryClient();
  const compare = location.search === '?compare' ? {baseRef:'main', headRef:'feature'} : undefined;
  Object.defineProperty(navigator, 'clipboard', {value:{writeText:async(value)=>{document.body.dataset.copied=value;}}});
  document.addEventListener('keydown', dispatchKeyScopes);
  function App() {
    const [fullscreen,setFullscreen] = useState(false);
    const [oid,setOid] = useState('a'.repeat(40));
    const [question,setQuestion] = useState(null);
    return <>
      <button onClick={()=>setOid('b'.repeat(40))}>B</button>
      <button onClick={()=>setOid('c'.repeat(40))}>C</button>
      <button onClick={()=>uiI18n.changeLanguage('en')}>EN</button>
      <output>{JSON.stringify(question)}</output>
      <div className="git-history-detail-pane" style={{height:'600px',width:fullscreen?'1160px':'390px'}}>
        {oid && <GitCommitDetailPane key={oid} projectId="project" worktreeId="tree"
          onOpenFile={()=>{}} commitOid={oid} compare={compare}
          commitInfo={{subject:'Subject '+oid, author:'Ada', date:'2026-12-31T21:04:00+08:00', parents:['d'.repeat(40)]}}
          onAskCommit={setQuestion} isFullscreen={fullscreen}
          onToggleFullscreen={()=>setFullscreen(!fullscreen)}
          onExitFullscreen={()=>setFullscreen(false)}
          onClose={()=>setOid('')} />}
      </div>
    </>;
  }
  uiI18n.changeLanguage('zh-CN').then(()=>createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}><TooltipProvider><App/></TooltipProvider></QueryClientProvider>
  ));
`;

const css = [
  'styles/tokens.css',
  'styles/themes.css',
  'styles/base.css',
  'features/git/styles/worktrees.css',
  'features/git/styles/reader.css',
  'features/git/styles/diff.css',
  'features/git/history/commit-detail/detail.css',
]
  .map((file) => readFileSync(path.join(FRONTEND_ROOT, 'src', file), 'utf8'))
  .join('\n');
const headHtml = `<style>*{box-sizing:border-box} ${css}</style>`;

const baseFile = {
  status: 'M',
  oldMode: '100644',
  newMode: '100644',
  blobSize: 50,
  added: 1,
  removed: 1,
  binary: false,
  submodule: false,
};
const files = [
  { ...baseFile, path: 'a/same.ts', status: 'A', removed: 0 },
  { ...baseFile, path: 'b/same.ts', status: 'D', added: 0 },
  { ...baseFile, path: 'images/logo.png', status: 'M', binary: true, added: null, removed: null },
  ...Array.from({ length: 12 }, (_, i) => ({ ...baseFile, path: 'src/file' + i + '.ts' })),
  { ...baseFile, path: 'z/renamed.ts', previousPath: 'before/name.ts', status: 'R' },
];

test('commit summary defers patches, reviews the selected path and restores focus and scroll', async ({
  page,
  mountBundle,
}) => {
  const patches: URL[] = [];
  await mountBundle({
    entryCode,
    headHtml,
    onRequest: async (req, res, url) => {
      const oid = 'a'.repeat(40);
      if (url.pathname.endsWith('/summary'))
        return sendJsonResponse(res, 200, { oid, files, totalAdded: 14, totalRemoved: 14 });
      if (url.pathname.endsWith('/files/diff')) {
        patches.push(url);
        const name = url.searchParams.get('path');
        const patch = [
          'diff --git a/' + name + ' b/' + name,
          '--- a/' + name,
          '+++ b/' + name,
          '@@ -1 +1 @@',
          '-old',
          '+new',
        ].join('\n');
        return sendJsonResponse(res, 200, { text: patch, binary: false });
      }
      if (url.pathname === '/api/bootstrap')
        return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
      if (req.method === 'PUT')
        return sendJsonResponse(res, 200, {
          file: {
            ...(await readJsonBody(req)),
            projectId: 'project',
            commitOid: oid,
            note: '',
            updatedAt: 'now',
          },
        });
      return sendJsonResponse(res, 200, { commitOid: oid, files: [] });
    },
  });
  const pane = page.locator('.git-commit-pane');
  const rows = pane.locator('.git-commit-file-row');
  await expect(rows).toHaveCount(files.length);
  await expect(rows.filter({ hasText: 'same.ts' })).toHaveCount(2);
  await expect(rows.filter({ hasText: 'same.ts' }).locator('.git-commit-row-directory')).toHaveText(
    ['a', 'b'],
  );
  await expect(rows.locator('[data-status="A"]')).toHaveCount(1);
  await page.getByRole('button', { name: '复制 Hash' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', 'a'.repeat(40));
  await expect(rows.locator('[data-status="D"]')).toHaveCount(1);
  await expect(pane.locator('.git-commit-subject')).toHaveText('Subject ' + 'a'.repeat(40));
  await expect(pane.locator('.git-diff-code')).toHaveCount(0);
  await page.getByRole('button', { name: '询问此提交' }).click();
  await expect(page.locator('output')).toHaveText(
    JSON.stringify({ fileCount: 16, additions: 14, deletions: 14 }),
  );
  expect(patches).toHaveLength(0);
  const renamed = rows.filter({ hasText: 'renamed.ts' });
  await renamed.scrollIntoViewIfNeeded();
  const before = await pane.evaluate((el) => el.scrollTop);
  expect(before).toBeGreaterThan(0);
  await renamed.click();
  await expect(pane.locator('.git-diff-code')).toContainText('new');
  await expect(pane.locator('.git-diff-code')).toBeFocused();
  expect(patches).toHaveLength(1);
  expect(patches[0]?.searchParams.get('path')).toBe('z/renamed.ts');
  expect(patches[0]?.searchParams.get('previousPath')).toBe('before/name.ts');
  await page.keyboard.press('v');
  await expect(pane.locator('.git-commit-viewed-btn')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(renamed).toBeFocused();
  await expect(renamed).toHaveAttribute('aria-current', 'true');
  expect(await pane.evaluate((el) => el.scrollTop)).toBe(before);
  await page.getByRole('button', { name: '查看完整差异' }).click();
  await expect(pane.locator('.git-commit-viewed-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(pane.locator('.git-commit-file-name')).toHaveText('z/renamed.ts');
  await rows.filter({ hasText: 'logo.png' }).click();
  await expect(pane.locator('.git-commit-file-body')).toContainText('二进制文件已变动');
  expect(patches).toHaveLength(1);
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await page.getByRole('button', { name: 'Back to summary' }).click();
  await expect(page.getByRole('button', { name: 'View full diff' })).toBeFocused();
  await page.getByRole('button', { name: 'Compare with parent' }).click();
  await expect(page.getByRole('button', { name: 'Ask about this commit' })).toBeVisible();
  await page.keyboard.press('/');
  const search = page.getByRole('textbox', { name: 'Filter files…' });
  await expect(search).toBeFocused();
  await search.fill('before/');
  await expect(rows).toHaveCount(1);
  await search.press('Escape');
  await expect(rows).toHaveCount(files.length);
  await page.getByRole('button', { name: 'Previous file (K)' }).click();
  await expect(pane.locator('.git-commit-file-name')).toHaveText('same.ts');
  await page.getByRole('radio', { name: 'All files stream' }).click();
  await expect(pane.locator('.git-commit-file-card')).toHaveCount(files.length);
  await page.getByRole('button', { name: 'Back to summary' }).click();
  await expect(page.getByRole('button', { name: 'Compare with parent' })).toBeFocused();
  await renamed.click();
  const card = pane.locator('.git-commit-file-card[data-active="true"]');
  await expect(card).toContainText('renamed.ts');
  await expect(card).toHaveAttribute('data-collapsed', 'false');
  await expect(card).toBeInViewport();
  await page.keyboard.press('f');
  await page.getByRole('button', { name: 'Close detail' }).click();
  await expect(pane).toHaveCount(0);
});

test('failed summary and patch can retry, and a late response cannot replace an empty commit', async ({
  page,
  mountBundle,
}) => {
  let summaries = 0;
  let patches = 0;
  let release: (() => void) | undefined;
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  await mountBundle({
    entryCode,
    headHtml,
    onRequest: async (_req, res, url) => {
      const oid = url.pathname.split('/commits/')[1]?.split('/')[0];
      if (url.pathname.endsWith('/summary')) {
        if (++summaries === 1)
          return sendJsonResponse(res, 500, { error: { message: 'summary failed' } });
        if (oid === 'b'.repeat(40)) {
          await slow;
        }
        const empty = oid === 'c'.repeat(40);
        return sendJsonResponse(res, 200, {
          oid,
          files: empty ? [] : files.slice(0, 1),
          totalAdded: empty ? 0 : 1,
          totalRemoved: 0,
        });
      }
      if (url.pathname.endsWith('/files/diff')) {
        if (++patches === 1)
          return sendJsonResponse(res, 500, { error: { message: 'patch failed' } });
        return sendJsonResponse(res, 200, { text: '', binary: false });
      }
      return sendJsonResponse(res, 200, { commitOid: oid, files: [] });
    },
  });
  const pane = page.locator('.git-commit-pane');
  await expect(pane).toContainText('summary failed');
  const retry = page.getByRole('button', { name: '重试' });
  await retry.click();
  await pane.locator('.git-commit-file-row').click();
  await expect(pane).toContainText('patch failed');
  await retry.click();
  await expect(pane).toContainText('此项没有可显示的差异');
  await page.getByRole('button', { name: '返回摘要' }).click();
  const pending = page.waitForRequest('**/commits/' + 'b'.repeat(40) + '/summary');
  await page.getByRole('button', { name: 'B', exact: true }).click();
  const request = await pending;
  const aborted = page.waitForEvent('requestfailed', (failed) => failed === request);
  await page.getByRole('button', { name: 'C', exact: true }).click();
  await expect(pane).toContainText('此项没有可显示的差异');
  release?.();
  await aborted;
  await expect(pane.locator('.git-commit-subject')).toHaveText('Subject ' + 'c'.repeat(40));
  await expect(pane.locator('.git-commit-file-row')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '查看完整差异' })).toHaveCount(0);
});

test('branch compare keeps its own tabs and excludes commit-only actions', async ({
  page,
  mountBundle,
}) => {
  const oid = 'a'.repeat(40);
  const requests: string[] = [];
  await mountBundle({
    entryCode,
    headHtml,
    initialPath: '/?compare',
    onRequest: (_req, res, url) => {
      requests.push(url.pathname);
      if (url.pathname.endsWith('/compare-commits'))
        return sendJsonResponse(res, 200, {
          items: [{ oid, author: 'Ada', date: '2026-12-31', subject: 'Branch commit' }],
          nextOffset: null,
        });
      if (url.pathname.endsWith('/compare-summary'))
        return sendJsonResponse(res, 200, {
          baseRef: 'main',
          headRef: 'feature',
          baseOid: 'b'.repeat(40),
          headOid: oid,
          mergeBaseOid: null,
          ahead: 1,
          behind: 0,
          files: [],
          totalAdded: 0,
          totalRemoved: 0,
        });
      return sendJsonResponse(res, 404, {});
    },
  });
  await expect(page.locator('.git-compare-header')).toContainText('main');
  await expect(page.locator('.git-commit-pane')).toHaveAttribute('data-mode', 'compare');
  await expect(page.getByRole('button', { name: '询问此提交' })).toHaveCount(0);
  await page.getByRole('tab', { name: /提交记录/ }).click();
  await expect(page.locator('.git-commit-pane')).toContainText('Branch commit');
  expect(requests.filter((url) => url.includes('/commits/'))).toEqual([]);
});
