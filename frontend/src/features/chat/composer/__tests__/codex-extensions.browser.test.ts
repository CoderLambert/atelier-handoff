/**
 * @file 验证 Codex 原生扩展在会话引擎中的信任说明与读取。
 * @implementation 使用回环响应验证按需、刷新、错误恢复、分类缺失和跨会话清理，不访问真实 CLI。
 * @updated 2027-01-02T01:24:50-08:00
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT } from '#e2e/drivers/component-bundle.js';
import { compile } from '@tailwindcss/node';

const entryCode = `
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {TooltipProvider} from '@components/ui/tooltip';
 import {EnginePicker} from '@features/chat/composer/engine-picker/engine-picker';
 import {uiI18n} from '@/i18n';
 const root=createRoot(document.getElementById('app'));
 const client=new QueryClient();
 const draft={mode:'readonly',text:'',model:'local',contextPaths:[],attachmentIds:[]};
 window.openSession=async(id,lang,theme)=>{
   await uiI18n.changeLanguage(lang);
   document.documentElement.dataset.theme=theme;
   const snapshot={project:{id:'p'},session:{id,engine:'codex'},messages:[],permissions:[]};
   root.render(<QueryClientProvider client={client}><TooltipProvider>
    <EnginePicker snapshot={snapshot} draft={draft} getDraft={()=>draft} newSession={false}/>
   </TooltipProvider></QueryClientProvider>);
 };
 window.openSession('isolated','zh','classic');
`;

test('Codex extensions require a deliberate load, isolate sessions and distinguish unavailable catalogs', async ({
  page,
  mountBundle,
}) => {
  const requests: string[] = [];
  await page.route('**/api/bootstrap*', (route) =>
    route.fulfill({ json: { csrfToken: 'fixture' } }),
  );
  await page.route('**/api/interop/engines?*', (route) => {
    const sessionId = new URL(route.request().url()).searchParams.get('sessionId');
    return route.fulfill({
      json: {
        target: sessionId
          ? {
              sessionId,
              scope: { kind: 'workspace', projectId: 'p' },
              generation: 0,
              engine: 'codex',
            }
          : undefined,
        engines: [
          {
            engine: 'codex',
            available: true,
            models: ['local'],
            codexModels: [{ model: 'local', efforts: ['high'] }],
            codexTrusted: sessionId !== 'isolated',
            approvalModes: ['readonly', 'approval'],
            nativePolicy: 'codex',
            capabilities: { resume: true, steer: true, approvals: true, mcp: ['stdio'] },
            tools: ['lsp_diagnostics'],
          },
        ],
      },
    });
  });
  await page.route('**/api/interop/codex', (route) => {
    const request = route.request();
    expect(request.method()).toBe('POST');
    const { sessionId } = request.postDataJSON();
    expect(request.postDataJSON()).toEqual({ sessionId, action: 'extensions' });
    requests.push(sessionId);
    if (requests.length === 1)
      return route.fulfill({ status: 503, json: { error: { message: 'private failure' } } });
    if (requests.length === 3) return route.fulfill({ json: {} });
    const trusted = sessionId === 'trusted';
    return route.fulfill({
      json: {
        extensions: {
          trusted,
          skills: [trusted ? 'trusted-only' : 'isolated-skill'],
          plugins: trusted ? ['sample@local'] : null,
          mcp: trusted ? ['local-service'] : null,
          hooks: trusted ? ['preToolUse · untrusted'] : null,
        },
      },
    });
  });
  const css = process.env.ATELIER_EXTENSIONS_CSS
    ? readFileSync(process.env.ATELIER_EXTENSIONS_CSS, 'utf8')
    : (
        await compile(
          `@import "./features/chat/chat.css";\n${readFileSync(join(FRONTEND_ROOT, 'src/styles.css'), 'utf8')}`,
          {
            base: join(FRONTEND_ROOT, 'src'),
            onDependency() {},
          },
        )
      ).build(
        [
          'components/ui/dialog.tsx',
          'components/ui/button.tsx',
          'components/ui/badge.tsx',
          'features/chat/composer/engine-picker/engine-picker.tsx',
          'features/chat/composer/engine-picker/codex-extensions.tsx',
          'features/chat/composer/engine-picker/codex-preferences.tsx',
        ].flatMap((rel) =>
          readFileSync(join(FRONTEND_ROOT, 'src', rel), 'utf8').split(/[\s"'`{}<>]/),
        ),
      );
  await page.setViewportSize({ width: 1280, height: 940 });
  await mountBundle({
    entryCode,
    headHtml: '<style>' + css + '</style>',
    bodyHtml: '<div id="app"></div>',
  });
  const screenshot = async (name: string) => {
    if (process.env.ATELIER_EXTENSIONS_EVIDENCE)
      await page.screenshot({ path: join(process.env.ATELIER_EXTENSIONS_EVIDENCE, name + '.png') });
  };
  await page.getByRole('button', { name: /会话引擎与协作/ }).click();
  const region = page.getByRole('region', { name: 'Codex 原生扩展' });
  await expect(region).toContainText('自动隔离');
  await expect(region).toContainText('工作台工具仍按各自权限审批');
  expect(requests).toEqual([]);
  await region.getByRole('button', { name: '读取清单' }).click();
  await expect(region.getByRole('alert')).toContainText('无法读取扩展清单');
  await expect(region).not.toContainText('private failure');
  await screenshot('failure');
  await region.getByRole('button', { name: '重试读取' }).click();
  await expect(region).toContainText('isolated-skill');
  await expect(region.getByText('隔离模式下未读取')).toHaveCount(3);
  await screenshot('isolated');
  await region.getByRole('button', { name: '刷新清单' }).click();
  await expect(region.getByRole('alert')).toBeVisible();
  await expect(region).not.toContainText('isolated-skill');
  await page.getByRole('tab', { name: '新建会话' }).click();
  await expect(region).toContainText('显式信任');
  await expect(region).toContainText('模型沙箱外');
  await expect(region.getByRole('button')).toHaveCount(0);
  await screenshot('new');
  await page.getByRole('tab', { name: '当前会话' }).click();
  await expect(region).toContainText('自动隔离');
  await page.evaluate("window.openSession('trusted','en','midnight')");
  const next = page.getByRole('region', { name: 'Codex extensions' });
  await expect(next).toContainText('Explicitly trusted');
  await expect(next).toContainText('outside the model sandbox');
  await expect(next).not.toContainText('isolated-skill');
  await next.getByRole('button', { name: 'Load list' }).click();
  await expect(next).toContainText('trusted-only');
  await expect(next).toContainText('preToolUse · Untrusted');
  await expect(next).toContainText('local-service');
  await screenshot('trusted');
  expect(requests).toEqual(['isolated', 'isolated', 'isolated', 'trusted']);
});
