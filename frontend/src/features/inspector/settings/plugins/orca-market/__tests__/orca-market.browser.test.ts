/**
 * @file 验证 Orca 市场在中文和英文桌面的交互。
 * @implementation Chromium 检查按需同步、部分失败、分页、筛选、URL 校验、重试和报告的本机版本边界。
 * @updated 2027-01-01T16:51:18+08:00
 */
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { readJsonBody, sendJsonResponse } from '#e2e/drivers/component-bundle.js';
import type { OrcaMarketEntry, OrcaReport } from '@shared/plugins/orca-market';

const commit = '0a69ea24922d5838559cbb9d93d34d532c53444c';
const drawUrl = 'https://github.com/stablyai/orca-plugins/tree/' + commit + '/plugins/excalidraw';
const drawing: OrcaMarketEntry = {
  id: 'stablyai.orca-excalidraw',
  name: 'Excalidraw',
  description: 'Draw and edit diagrams on a shared canvas.',
  source: 'official',
  version: '2.7.0',
  url: drawUrl,
  commit,
  contentHash: 'a'.repeat(64),
  execution: 'trusted-worker',
  categories: ['editor'],
  contributes: ['editors'],
};
const sqliteCommit = '7052077d75e572688be3c7bc3d1e6826f88fc3ed';
const sqlite: OrcaMarketEntry = {
  ...drawing,
  id: 'stablyai.orca-sqlite-browser',
  name: 'SQLite Browser',
  version: '2.0.1',
  url: 'https://github.com/stablyai/orca-plugins/tree/' + sqliteCommit + '/plugins/sqlite-browser',
  execution: 'sandboxed-ui',
  commit: sqliteCommit,
  contributes: ['customEditors'],
};
const names = [
  'One Dark Pro',
  'Workspace Scripts',
  'Git Control',
  'JSON Inspector',
  'Markdown Outline',
  'Terminal Tabs',
  'Quick Notes',
  'CSV Viewer',
  'Image Preview',
  'Project Tasks',
  'Diff Reader',
];
const entries: OrcaMarketEntry[] = [
  drawing,
  sqlite,
  ...names.map((name, i) => ({
    ...drawing,
    id: 'example.' + i,
    name,
    source: 'community' as const,
    version: '1.0.0',
    description: '',
    url: 'https://github.com/example/plugin-' + i + '/tree/' + commit,
  })),
];
const report: OrcaReport = {
  url: drawUrl,
  commit,
  conversion: { kind: 'unsupported', reason: 'trusted_worker' },
  warnings: [],
  analysis: {
    id: 'orca-excalidraw',
    name: 'Excalidraw',
    version: '2.7.0',
    execution: 'trusted-worker',
    capabilities: ['workspace:read'],
    contributes: ['editors'],
    requirements: [
      { method: 'workspace.readContext', status: 'covered', file: 'src/panel.ts', line: 14 },
      { method: 'document.open', status: 'missing', file: 'src/editor.ts', line: 68 },
    ],
    warnings: ['trusted_worker'],
    coverage: 50,
    cost: 'medium',
    strategy: 'extend',
  },
};

for (const locale of ['zh-CN', 'en'] as const) {
  test(`Orca marketplace catalog and source analysis (${locale})`, async ({
    page,
    mountBundle,
  }) => {
    const zh = locale === 'zh-CN';
    const evidence = process.env.ATELIER_ORCA_MARKET_EVIDENCE_DIR;
    const cssPath = process.env.ATELIER_ORCA_MARKET_STYLESHEET;
    const requests: string[] = [];
    let failOnce = true;
    const address = 'https://github.com/example/new-plugin';
    await page.setViewportSize(zh ? { width: 1280, height: 800 } : { width: 1440, height: 900 });
    await mountBundle({
      entryCode: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
      import {OrcaMarketDialog} from '@features/inspector/settings/plugins/orca-market/market-dialog';
      import {workbenchPluginBridge} from '@/app/plugins/host-sdk/workbench-bridge-registry';
      workbenchPluginBridge.register({getActiveSessionId:()=> 'fixture-session',getActiveProjectId:()=> 'fixture-project',insertToComposer:async(request)=>{document.body.dataset.insert=JSON.stringify(request);return {ok:true}}});
      import {initializeUiLanguage} from '@/i18n';
      import {STORAGE_KEYS} from '@/app/storage-keys';
      localStorage.setItem(STORAGE_KEYS.uiLanguage,${JSON.stringify(locale)});
      await initializeUiLanguage();
      document.documentElement.dataset.theme=${JSON.stringify(zh ? 'obsidian' : 'midnight')};
      document.documentElement.classList.toggle('dark',${!zh});
      createRoot(document.getElementById('app')).render(<QueryClientProvider client={new QueryClient()}><OrcaMarketDialog projects={[]} onInstall={source=>document.body.dataset.preview=source}/></QueryClientProvider>);`,
      onRequest: async (req, res, url) => {
        if (url.pathname === '/api/bootstrap')
          return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
        requests.push(url.pathname + url.search);
        if (url.pathname.endsWith('/catalog'))
          return sendJsonResponse(res, 200, {
            entries,
            sources: ['official', 'community'].map((source) => ({
              source,
              updatedAt: '2026-12-31T13:45:00Z',
              stale: source === 'community' && !url.search,
              error: source === 'community' && !url.search ? 'rate limit' : null,
            })),
          });
        if (url.pathname.endsWith('/analyze')) {
          const body = await readJsonBody(req);
          if (JSON.stringify(body) === JSON.stringify({ url: drawUrl }))
            return sendJsonResponse(res, 200, report);
          expect(body).toEqual({ url: address });
          if (failOnce) {
            failOnce = false;
            return sendJsonResponse(res, 503, {
              error: { code: 'TEMPORARY_ERROR', message: 'Source unavailable' },
            });
          }
          return sendJsonResponse(res, 200, {
            ...report,
            conversion: { kind: 'theme' },
            url: address + '/tree/' + commit,
            analysis: { ...report.analysis, coverage: null },
          });
        }
        return sendJsonResponse(res, 404, {});
      },
    });
    if (cssPath) await page.addStyleTag({ content: await readFile(cssPath, 'utf8') });
    const trigger = page.getByRole('button', { name: zh ? '浏览市场' : 'Browse marketplace' });
    expect(requests).toHaveLength(0);
    await trigger.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(zh ? '已缓存 · 同步失败' : 'Cached · sync failed');
    await dialog.getByRole('button', { name: zh ? '刷新目录' : 'Refresh catalog' }).click();
    await expect.poll(() => requests.some((r) => r.includes('?refresh=1'))).toBe(true);
    await expect(dialog).not.toContainText(zh ? '已缓存 · 同步失败' : 'Cached · sync failed');
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: join(evidence, 'catalog-' + locale + '.png') });
    }
    await dialog.getByRole('button', { name: zh ? '下一页' : 'Next' }).click();
    await expect(dialog).toContainText('Diff Reader');
    const search = dialog.getByRole('searchbox');
    await search.fill('not-in-catalog');
    await expect(dialog).toContainText(zh ? '未找到符合条件的扩展' : 'No extensions match');
    await search.fill('');
    await dialog.getByRole('combobox', { name: zh ? '来源' : 'Source' }).click();
    await page.getByRole('option', { name: zh ? '官方' : 'Official', exact: true }).click();
    await dialog.getByRole('combobox', { name: zh ? '兼容性' : 'Compatibility' }).click();
    await page
      .getByRole('option', { name: zh ? '有限本地适配' : 'Limited local adapter', exact: true })
      .click();
    await expect(dialog.getByRole('listitem')).toHaveCount(1);
    await dialog
      .getByRole('button', { name: zh ? '分析 Excalidraw' : 'Analyze Excalidraw' })
      .click();
    await expect(dialog.getByRole('article')).toContainText(
      zh ? '有限功能适配包' : 'tested local adapter',
    );
    await expect(dialog.getByRole('article')).toContainText('src/editor.ts:68');
    await expect(dialog.getByRole('article')).toContainText('50%');
    await expect(
      dialog.getByRole('button', { name: zh ? '预览本机适配包' : 'Preview local adapter' }),
    ).toBeEnabled();
    await expect(
      dialog.getByRole('heading', { name: zh ? '分析限制' : 'Analysis limitations' }),
    ).toBeVisible();
    if (evidence) await page.screenshot({ path: join(evidence, 'analysis-' + locale + '.png') });
    const input = dialog.getByRole('textbox', {
      name: zh ? 'GitHub 仓库或插件目录' : 'GitHub repository or plugin directory',
    });
    await input.fill('https://other.example/repo');
    await input.press('Enter');
    await expect(dialog.getByRole('alert')).toContainText('GitHub');
    await input.fill(address);
    await input.press('Enter');
    await expect(dialog.getByRole('alert')).toContainText(
      zh ? '源码分析失败' : 'Source analysis failed',
    );
    await dialog.getByRole('button', { name: zh ? '重试' : 'Retry' }).click();
    await expect(dialog.getByRole('article')).toContainText(
      zh ? '证据不足' : 'Insufficient evidence',
    );
    await expect(dialog.getByRole('article')).toContainText(
      zh ? '未经运行验证' : 'Not runtime-tested',
    );
    await dialog.getByRole('button', { name: zh ? '让智能体适配' : 'Adapt with an agent' }).click();
    const task = dialog.getByRole('textbox', { name: zh ? '智能体适配任务' : 'Adapter task' });
    await expect(task).toHaveValue(new RegExp(commit));
    const taskText = await task.inputValue();
    expect(taskText).toContain(address + '/tree/' + commit);
    expect(taskText).not.toContain('Excalidraw');
    await dialog
      .getByRole('button', { name: zh ? '追加到当前会话草稿' : 'Append to current session draft' })
      .click();
    const request = await page.locator('body').getAttribute('data-insert');
    expect(request).toBeTruthy();
    expect(JSON.parse(request ?? 'null')).toEqual({ text: taskText, mode: 'append', focus: true });
    await dialog
      .getByRole('button', { name: zh ? '预览转换包' : 'Preview converted package' })
      .click();
    await expect(page.locator('body')).toHaveAttribute(
      'data-preview',
      'orca:' + address + '/tree/' + commit,
    );
    await trigger.click();
    await dialog.getByRole('searchbox').fill('SQLite Browser');
    const editor = dialog.getByRole('listitem').filter({ hasText: 'SQLite Browser' });
    await expect(editor).toContainText(zh ? '已有审核版本' : 'Reviewed release');
    await editor
      .getByRole('button', { name: zh ? '预览转换包' : 'Preview converted package' })
      .click();
    await expect(page.locator('body')).toHaveAttribute('data-preview', 'orca:' + sqlite.url);
  });
}
