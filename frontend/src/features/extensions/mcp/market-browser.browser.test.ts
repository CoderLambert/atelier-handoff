/**
 * @file 验证全屏 MCP 市场的分类筛选、预览重试、OAuth 提示与多条目报错流程（Playwright L2 组件层）。
 * @implementation 复用 Playwright component fixture 与受控 fetch 响应测试精选导入与 GitHub 多条目配置交互。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';

const ENTRY_CODE = `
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
`;

test('MCP market supports category filtering, preview retry, OAuth guidance, and multi-entry import errors', async ({
  page,
  mountBundle,
}) => {
  await mountBundle({
    entryCode: ENTRY_CODE,
    serveHttp: false,
    format: 'esm',
  });

  await page.getByRole('button', { name: 'Collaboration & Wiki', exact: true }).click();
  await page.getByRole('button', { name: /Notion/ }).click();

  await expect(page.getByText(/Browser OAuth is not supported yet/)).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();

  await expect(page.getByText('https://mcp.notion.com/mcp')).toBeVisible();
  await page.getByRole('button', { name: 'Import into current project', exact: true }).click();
  await page.getByRole('button', { name: 'Configure & test' }).click();
  const opened = await page.evaluate(
    () => (window as unknown as { __openedForTest: string[] }).__openedForTest,
  );
  expect(opened).toEqual(['notion']);

  await page.getByRole('button', { name: /Back to results/ }).click();
  await page.getByRole('searchbox').fill('https://github.com/sample/repo');
  await page.getByRole('button', { name: 'Search', exact: true }).click();

  await page.getByRole('button', { name: /\.mcp\.json/ }).click();
  await expect(page.getByText('https://healthy.example.com/mcp')).toBeVisible();

  const importButtons = page.getByRole('button', {
    name: 'Import into current project',
    exact: true,
  });
  await importButtons.nth(0).click();
  const alertText = await page.getByRole('alert').textContent();
  expect(alertText?.trim().length).toBeGreaterThan(0);

  await importButtons.nth(1).click();
  await expect(page.getByRole('button', { name: 'Imported', exact: true })).toBeVisible();
});
