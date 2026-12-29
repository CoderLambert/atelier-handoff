/**
 * @file 验证全屏 MCP 市场的分类筛选、预览重试、OAuth 提示与多条目报错流程。
 * @implementation 用无头 Chromium 与受控 fetch 响应测试精选导入与 GitHub 多条目配置交互。
 * @updated 2026-12-09T01:33:00-06:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const browserPath = [process.env.ATELIER_TEST_CHROMIUM, '/usr/bin/chromium'].find(
  (path) => path && existsSync(path),
);

test(
  'MCP market supports category filtering, preview retry, OAuth guidance, and multi-entry import errors',
  {
    skip: !browserPath,
    timeout: 30_000,
  },
  async () => {
    const root = fileURLToPath(new URL('../../../../', import.meta.url));
    const bundle = await build({
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        loader: 'tsx',
        contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
        import { uiI18n } from '@/i18n';
        import { McpMarket } from '@features/extensions/mcp/market';

        const githubRepoUrl = 'https://github.com/sample/repo';
        const githubConfigUrl = 'https://raw.githubusercontent.com/sample/repo/main/.mcp.json';
        const installed = [];
        let notionPreviewAttempts = 0;

        const notionEntry = {
          kind: 'mcp',
          key: 'com.notion/mcp',
          name: 'mcp',
          description: 'Official Notion MCP',
          location: 'registry:=com.notion/mcp',
          revision: 'rev-notion-1',
          transport: { type: 'http', url: 'https://mcp.notion.com/mcp' },
        };

        const githubEntries = [
          {
            kind: 'mcp',
            key: 'broken-server',
            name: 'broken-server',
            description: 'Fails on import',
            location: githubConfigUrl,
            revision: 'rev-gh-1',
            transport: { type: 'http', url: 'https://broken.example.com/mcp' },
          },
          {
            kind: 'mcp',
            key: 'healthy-server',
            name: 'healthy-server',
            description: 'Succeeds on import',
            location: githubConfigUrl,
            revision: 'rev-gh-1',
            transport: { type: 'http', url: 'https://healthy.example.com/mcp' },
          },
        ];

        const jsonResponse = (data, status = 200) =>
          new Response(JSON.stringify(data), {
            status,
            headers: { 'content-type': 'application/json' },
          });

        window.fetch = async (input, init) => {
          const url = typeof input === 'string' ? input : input.url;
          const pathname = new URL(url, 'http://localhost').pathname;
          if (pathname === '/api/bootstrap') return jsonResponse({ csrfToken: 'fixture' });
          if (pathname === '/api/projects/proj-1/extensions') {
            return jsonResponse({ items: installed });
          }
          if (pathname === '/api/projects/proj-1/extensions/public-preview') {
            const body = JSON.parse(String(init?.body ?? '{}'));
            if (body.source === 'registry:=com.notion/mcp') {
              notionPreviewAttempts += 1;
              if (notionPreviewAttempts === 1) {
                return jsonResponse(
                  { error: { code: 'PUBLIC_SOURCE_FAILED', message: 'Registry timeout' } },
                  502,
                );
              }
              return jsonResponse({ items: [notionEntry] });
            }
            if (body.source === githubRepoUrl) {
              return jsonResponse({ items: [{ kind: 'mcp', key: '.mcp.json', name: '.mcp.json', description: '.mcp.json', location: githubConfigUrl }] });
            }
            if (body.source === githubConfigUrl) {
              return jsonResponse({ items: githubEntries });
            }
            return jsonResponse({ items: [] });
          }
          if (pathname === '/api/projects/proj-1/extensions/public-import') {
            const body = JSON.parse(String(init?.body ?? '{}'));
            if (body.key === 'broken-server') {
              return jsonResponse(
                { error: { code: 'CONFLICT', message: 'Duplicate MCP name in project' } },
                409,
              );
            }
            const created = {
              id: 'ext-' + body.key,
              projectId: 'proj-1',
              kind: 'mcp',
              name: body.key === 'com.notion/mcp' ? 'notion' : body.key,
              description: 'Imported MCP',
              enabled: true,
              version: 1,
              source: body.source,
              supported: true,
              allowedTools: [],
              tools: [],
              transport: { type: 'http', url: 'https://mcp.notion.com/mcp' },
              origin: {
                location: body.source,
                key: body.key,
                revision: body.revision ?? 'rev-1',
              },
            };
            installed.push(created);
            return jsonResponse({ item: created, changed: true });
          }
          return jsonResponse({}, 404);
        };

        window.__openedForTest = [];
        uiI18n.changeLanguage('en').then(() => createRoot(document.getElementById('app')).render(
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <McpMarket
              scope={{ type: 'project', projectId: 'proj-1' }}
              projectName="Demo Project"
              onClose={() => {}}
              onSaved={() => {}}
              onOpenAndTest={(item) => window.__openedForTest.push(item.name)}
            />
          </QueryClientProvider>
        ));
      `,
      },
      tsconfig: root + '/tsconfig.json',
      bundle: true,
      write: false,
      format: 'esm',
      loader: { '.css': 'empty' },
    });

    const browser = await chromium.launch({ executablePath: browserPath, headless: true });

    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      await page.setContent('<!doctype html><div id="app"></div>');
      await page.addScriptTag({
        type: 'module',
        content: bundle.outputFiles[0]?.text ?? '',
      });

      // 1. Filter by category and open curated OAuth item (Notion)
      await page.getByRole('button', { name: 'Collaboration & Wiki', exact: true }).click();
      await page.getByRole('button', { name: /Notion/ }).click();

      // OAuth guidance is shown, and initial preview failure exposes Retry button
      await page.getByText(/Browser OAuth is not supported yet/).waitFor();
      await page.getByRole('button', { name: 'Retry' }).click();

      // Preview recovers after retry, import succeeds, Configure & test invokes callback
      await page.getByText('https://mcp.notion.com/mcp').waitFor();
      await page.getByRole('button', { name: 'Import into current project', exact: true }).click();
      await page.getByRole('button', { name: 'Configure & test' }).click();
      const opened = await page.evaluate(
        () => (window as unknown as { __openedForTest: string[] }).__openedForTest,
      );
      assert.deepEqual(opened, ['notion']);

      // 2. Return to list and load a multi-entry GitHub .mcp.json URL
      await page.getByRole('button', { name: /Back to results/ }).click();
      await page.getByRole('searchbox').fill('https://github.com/sample/repo');
      await page.getByRole('button', { name: 'Search', exact: true }).click();

      // Open the first entry (file has 2 entries -> multi-entry detail view)
      await page.getByRole('button', { name: /\.mcp\.json/ }).click();
      await page.getByText('https://healthy.example.com/mcp').waitFor();

      // Failing import on entry #1 must surface the error alert visibly in multi-entry view
      const importButtons = page.getByRole('button', {
        name: 'Import into current project',
        exact: true,
      });
      await importButtons.nth(0).click();
      const alertText = await page.getByRole('alert').textContent();
      assert.ok(alertText && alertText.trim().length > 0);

      // Importing entry #2 still succeeds independently
      await importButtons.nth(1).click();
      await page.getByRole('button', { name: 'Imported', exact: true }).waitFor();
    } finally {
      await browser.close();
    }
  },
);
