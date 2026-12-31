/**
 * @file 验证 MCP 列表和编辑器的使用方式联动。
 * @implementation 通过模拟项目接口检查部分更新、共享限制和编辑回显。
 * @updated 2026-12-31T17:45:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';

const entryCode = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { uiI18n } from '@/i18n';
  import { ExtensionCatalog } from '@features/extensions/catalog';
  const items = ['plane', 'shared'].map(name => ({
    name, id:name, kind:'mcp', projectId:'demo', source:'manual', description:'', enabled:true,
    version:1, status:'connected', shareAcrossProjects:name==='shared',
    transport:{type:'stdio',command:'fixture',args:[],envNames:[]}, tools:[], allowedTools:[],
  }));
  window.fetch = async (url, init) => {
    if(String(url).endsWith('/bootstrap')) return Response.json({csrfToken:'test'});
    if(init?.method==='PATCH') {
      const patch=JSON.parse(init.body);
      window.lastPatch=patch;
      Object.assign(items[0],patch,{version:items[0].version+1});
      return Response.json({item:items[0]});
    }
    return Response.json({items});
  };
  uiI18n.changeLanguage('en').then(()=>createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={new QueryClient()}>
      <ExtensionCatalog scope={{type:'project', projectId:'demo'}} projectName="Demo" kind="mcp" />
    </QueryClientProvider>
  ));
`;

test('MCP catalog saves only usage flags, blocks shared discovery and reflects changes in editor', async ({
  page,
  mountBundle,
}) => {
  await mountBundle({ entryCode, serveHttp: false, format: 'esm' });
  const usage = page.getByRole('combobox', { name: 'plane Usage mode' });
  await expect(usage).toHaveText('Manual');
  await page.getByRole('combobox', { name: 'shared Usage mode' }).click();
  const auto = page.getByRole('option', { name: 'Auto-discover' });
  await expect(auto).toBeDisabled();
  await page.keyboard.press('Escape');
  await usage.click();
  await auto.click();
  await expect(usage).toHaveText('Auto-discover');
  expect(await page.evaluate(() => Reflect.get(window, 'lastPatch'))).toEqual({
    version: 1,
    enabled: true,
    autoUseInChat: true,
  });
  await page.getByRole('button', { name: 'plane', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('combobox', { name: 'Usage mode' })).toHaveText(
    'Auto-discover',
  );
});
