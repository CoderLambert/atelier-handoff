/**
 * @file 在 Chromium 量化引擎设置的冷启动与缓存展示。
 * @implementation 通过独立延迟的 HTTP 探测替身覆盖当前会话、新引擎及后台重查。
 * @updated 2027-01-01T21:49:00+08:00
 */
import type { Page } from '@playwright/test';
import { setTimeout } from 'node:timers/promises';
import { expect, test } from '#e2e/component-fixtures.js';
import type { InteropEngine } from '@shared/sessions/interop/http';

const engine = (id: InteropEngine['engine']): InteropEngine => ({
  engine: id,
  available: true,
  models: [id + '-model'],
  approvalModes: ['readonly'],
  nativePolicy: id === 'claude' ? 'claude' : id === 'codex' ? 'codex' : 'read_only',
  ...(id === 'codex' && { codexModels: [{ model: 'codex-model', efforts: ['low', 'high'] }] }),
  tools: [],
  capabilities: { resume: true, steer: false, approvals: false, mcp: [] },
});
const engines = ['claude', 'codex', 'acp', 'opencode', 'pi'] as const;
const target = {
  sessionId: 's',
  engine: 'opencode',
  generation: 0,
  scope: { kind: 'workspace', projectId: 'p' },
};
const entryCode = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {Provider} from 'react-redux';
  import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
  import {TooltipProvider} from '@components/ui/tooltip';
  import {store} from '@/app/store';
  import {uiI18n} from '@/i18n';
  import {useEngines} from '@/use-query/interop/use-engines';
  import {interopKeys} from '@/use-query/interop/keys';
  import {EnginePicker} from '@/features/chat/composer/engine-picker/engine-picker';
  const client=new QueryClient();
  const draft={text:'unsent',model:'opencode-model',mode:'readonly',attachmentIds:[],contextPaths:[]};
  const snapshot={session:{id:'s',engine:'opencode'},project:{id:'p'},permissions:[],messages:[]};
  function Fixture(){
    const query=useEngines('p','s',true,'opencode');
    return <><output>{query.data ? 'cached' : 'cold'}</output><EnginePicker snapshot={snapshot} draft={draft}
        getDraft={()=>draft} newSession={false} busy={false} preferencesDisabled={false} onDraftChange={()=>{}}
        onModelChange={()=>{}} onModeChange={()=>{}} onOpenSession={()=>{}} defaultModel='claude-model' /></>;
  }
  window.expire = () => {
    for(const query of client.getQueryCache().findAll({queryKey:interopKeys.scopes})){
      client.setQueryData(query.queryKey, query.state.data, {updatedAt:Date.now()-120000});
    }
  };
  uiI18n.changeLanguage('en').then(()=>createRoot(document.getElementById('app')).render(
    <Provider store={store}><QueryClientProvider client={client}><TooltipProvider><Fixture /></TooltipProvider></QueryClientProvider></Provider>));
`;

function measure(page: Page, trigger: string, model: string) {
  return page.evaluate(
    ({ trigger, model }) => {
      const control = [
        ...document.querySelectorAll<HTMLElement>('[aria-label], [role="tab"]'),
      ].find((element) =>
        (element.getAttribute('aria-label') || element.textContent || '').includes(trigger),
      );
      if (!control) throw new Error('Missing probe trigger ' + trigger);
      return new Promise<number>((resolve) => {
        const start = performance.now();
        const observer = new MutationObserver(() => {
          if (
            [...document.querySelectorAll('[role="dialog"] [role="combobox"]')].some((item) =>
              item.textContent?.includes(model),
            )
          ) {
            observer.disconnect();
            resolve(Math.round(performance.now() - start));
          }
        });
        observer.observe(document.body, { subtree: true, childList: true, attributes: true });
        control.click();
      });
    },
    { trigger, model },
  );
}

test('current and new engine settings use scoped cached probes', async ({ page, mountBundle }) => {
  const probeGroups: string[][] = [];
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== '/api/interop/engines') return route.fulfill({ json: {} });
    const requested = url.searchParams.get('engine');
    const sessionId = url.searchParams.get('sessionId');
    const selected = engines.filter((id) => !requested || id === requested);
    probeGroups.push(selected.filter((id) => id !== 'claude'));
    const entries = await Promise.all(
      selected.map(async (id) => {
        await setTimeout(id === 'acp' ? 450 : id === 'claude' ? 0 : 85);
        return engine(id);
      }),
    );
    return route.fulfill({ json: { engines: entries, ...(sessionId && { target }) } });
  });
  await mountBundle({ entryCode, bodyHtml: '<div id="app"></div>' });
  await expect(page.locator('output')).toHaveText('cached');
  await page.evaluate('window.expire()');
  const currentMs = await measure(page, 'Session engine and collaboration', 'opencode-model');
  const newMs = await measure(page, 'New session', 'opencode-model');
  await page.getByRole('radio', { name: 'Pi', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Model' })).toHaveText('pi-model');
  await page.getByRole('radio', { name: 'OpenCode', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Model' })).toHaveText('opencode-model');
  process.stdout.write(JSON.stringify({ currentMs, newMs, probeGroups }) + '\n');
  expect(probeGroups).toEqual([['opencode'], ['opencode'], ['opencode'], ['pi']]);
});

const codexEntryCode = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {Provider} from 'react-redux';
  import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
  import {createMemoryHistory,createRootRoute,createRouter,RouterProvider} from '@tanstack/react-router';
  import {TooltipProvider} from '@components/ui/tooltip';
  import {store} from '@/app/store';
  import {uiI18n} from '@/i18n';
  import SessionChat from '@/app/session/chat';
  import {interopKeys} from '@/use-query/interop/keys';
  const client=new QueryClient();
  const at='2027-01-01T00:00:00Z';
  const snapshot={
    session:{id:'s',engine:'codex',projectId:'p',title:'Fixture Codex',createdAt:at,updatedAt:at,status:'active',memoryDisabled:true,sdkSessionId:null,
      draft:{text:'unsent',model:'codex-model',mode:'readonly',executionPreference:'project-v1',attachmentIds:[],contextPaths:[]}},
    project:{id:'p',name:'fixture',available:true,path:'/fixture',branch:'',createdAt:at},
    permissions:[],messages:[],events:[],attachments:[],artifacts:[],runs:[],tools:[],cursor:0,
  };
  const Fixture=()=> <SessionChat snapshot={snapshot} defaultModel='claude-model' nativeExecution={true} onError={()=>{}} onSent={async()=>{}} onOpenSession={()=>{}} />;
  const router=createRouter({routeTree:createRootRoute({component:Fixture}),history:createMemoryHistory()});
  window.expire = () => {
    const key=interopKeys.engines('p','s','codex');
    client.setQueryData(key, client.getQueryData(key), {updatedAt:Date.now()-120000});
  };
  uiI18n.changeLanguage('en').then(()=>createRoot(document.getElementById('app')).render(
    <Provider store={store}><QueryClientProvider client={client}><TooltipProvider><RouterProvider router={router}/></TooltipProvider></QueryClientProvider></Provider>));
`;

test('Codex current settings show cached controls while the real composer refreshes', async ({
  page,
  mountBundle,
}) => {
  const probes: string[] = [];
  let resolveRefresh: (() => void) | undefined;
  const holdRefresh = new Promise<void>((resolve) => {
    resolveRefresh = resolve;
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/advisors')
      return route.fulfill({ json: { items: [], domains: [], issues: [] } });
    if (url.pathname !== '/api/interop/engines') return route.fulfill({ json: {} });
    probes.push(url.searchParams.get('engine') ?? 'all');
    if (probes.length === 2) await holdRefresh;
    return route.fulfill({
      json: { engines: [engine('codex')], target: { ...target, engine: 'codex' } },
    });
  });
  await mountBundle({ entryCode: codexEntryCode, bodyHtml: '<div id="app"></div>' });
  await expect(page.getByRole('button', { name: /Model.*codex-model/ })).toBeEnabled();
  await page.evaluate('window.expire()');
  try {
    const elapsedMs = await measure(page, 'Session engine and collaboration', 'codex-model');
    await expect.poll(() => probes).toEqual(['codex', 'codex']);
    await expect(page.getByRole('dialog').getByRole('combobox', { name: 'Model' })).toHaveText(
      'codex-model',
    );
    process.stdout.write(JSON.stringify({ codexCurrentMs: elapsedMs, probes }) + '\n');
  } finally {
    resolveRefresh?.();
  }
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect.poll(() => probes).toEqual(['codex', 'codex', 'codex']);
  await expect(page.getByRole('button', { name: 'Check again' })).toBeEnabled();
});
