/**
 * @file 验证历史回忆的按需检索、分批查找和来源复验。
 * @implementation 用本地 HTTP 替身检查双语工作流，验证轨迹跳转、旧来源失效和跨项目切换。
 * @updated 2027-01-01T02:26:20+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';
import type { Page } from '@playwright/test';
import type { HistoryHit, HistoryView } from '@shared/memory/history';

const entryCode = `
 import React,{useState} from 'react';
 import {createRootRoute,createRoute,createRouter,createMemoryHistory,RouterProvider} from '@tanstack/react-router';
 import {createRoot} from 'react-dom/client';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {TooltipProvider} from '@components/ui/tooltip';
 import {uiI18n} from '@/i18n';
 import {MemoryPauseMenu} from '@features/chat/composer/memory-pause-menu';
 const client=new QueryClient();
 window.cached=()=>client.getMutationCache().getAll().length + client.getQueryCache().getAll().length;
 window.english=()=>uiI18n.changeLanguage('en');
 function App(){
   const [projectId,setProjectId]=useState('alpha');
   window.switchProject=setProjectId;
   return <MemoryPauseMenu projectId={projectId} newSession disabled={false} onChange={()=>{}}/>;
 }
 const root=createRootRoute();
 const home=createRoute({getParentRoute:()=>root,path:'/',component:App});
 const trace=createRoute({getParentRoute:()=>root,path:'/sessions/$sessionId/trace/$runId',component:()=> <p>{router.state.location.pathname}</p>});
 const router=createRouter({routeTree:root.addChildren([home,trace]),history:createMemoryHistory({initialEntries:['/']})});
 createRoot(document.getElementById('app')).render(
   <QueryClientProvider client={client}><TooltipProvider><RouterProvider router={router}/></TooltipProvider></QueryClientProvider>
 );
`;

const identity = {
  messageId: 'message-03',
  sessionId: 'session-02',
  runId: 'run-01',
  fingerprint: 'a'.repeat(64),
};
const hit: HistoryHit = {
  ...identity,
  title: '工作树隔离方案',
  role: 'user',
  createdAt: '2026-01-01T03:00:00Z',
  kind: 'decision',
  excerpt: '最终决定用工作树隔离。',
  context: [{ role: 'assistant', excerpt: '可保留独立开发环境。' }],
};
const cursor = { sessionId: 'session-01', before: 32 };
const initial: HistoryView = { hits: [hit], partial: true, next: cursor };
const path = '/api/projects/alpha/memory-history';
async function mount(page: Page) {
  const sent: Record<string, unknown>[] = [];
  const state = { view: initial, status: 200, sourceStatus: 200, wait: Promise.resolve() };
  const mounted = await mountComponentBundle(page, {
    entryCode,
    htmlLang: 'zh',
    bodyHtml: '<div id="app"></div>',
    serveHttp: true,
    async onRequest(req, res, url) {
      if (url.pathname === '/api/bootstrap')
        return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
      if (req.method !== 'POST') return sendJsonResponse(res, 405, {});
      sent.push({ path: url.pathname, ...(await readJsonBody(req)) });
      if (url.pathname.endsWith('/source')) {
        await state.wait;
        return sendJsonResponse(res, state.sourceStatus, { valid: true });
      }
      return sendJsonResponse(res, state.status, state.view);
    },
  });
  const dialog = page.getByRole('dialog');
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  const click = (name: string) => button(name).click();
  const input = dialog.getByRole('textbox');
  async function open(en = false) {
    await page.getByRole('button', { name: en ? 'Automatic memory' : '自动记忆' }).click();
    await page.getByRole('menuitem', { name: en ? 'Recall history' : '历史回忆' }).click();
    await expect(input).toHaveAccessibleName(en ? 'Search history' : '搜索历史');
  }
  return { ...mounted, sent, state, dialog, button, click, input, open };
}

test('submit locally and explicitly, inspect context, replace the batch and clear history on exit', async ({
  page,
}) => {
  const { open, dialog, sent, input, click, button, state, pageErrors, close } = await mount(page);
  try {
    await open();
    await expect(input).toBeFocused();
    for (const text of ['本机', '当前项目', '不调用模型', '不注入', '16', '320', '12', '现行规则'])
      await expect(dialog).toContainText(text);
    await input.fill('  树 ');
    await expect(button('搜索')).toBeDisabled();
    await input.fill('  工作树  ');
    expect(sent).toEqual([]);
    await input.press('Enter');
    for (const text of [hit.title, hit.excerpt, '用户决定', '2026', '结果可能不完整'])
      await expect(dialog).toContainText(text);
    await dialog.getByText('相关上下文').click();
    await expect(dialog.getByText('可保留独立开发环境。', { exact: false })).toBeVisible();
    expect(sent).toEqual([{ path, query: '工作树', confirmed: true }]);
    state.view = {
      hits: [
        { ...hit, kind: 'discussion', role: 'assistant', excerpt: '更早的讨论。', context: [] },
      ],
      partial: false,
      next: null,
    };
    await click('查更早一批');
    await expect(dialog).toContainText('更早的讨论。');
    await expect(dialog.getByText(hit.excerpt)).toHaveCount(0);
    await expect(button('查更早一批')).toHaveCount(0);
    expect(sent[1]).toEqual({ path, query: '工作树', cursor, confirmed: true });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => page.evaluate('window.cached()')).toBe(0);
    await open();
    await expect(input).toHaveValue('');
    await expect(dialog.getByText('更早的讨论。')).toHaveCount(0);
    expect(sent).toHaveLength(2);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('clear inaccessible sources, retry failures and navigate only after verification', async ({
  page,
}) => {
  const { open, dialog, sent, input, click, state, pageErrors, close } = await mount(page);
  try {
    await page.evaluate('window.english()');
    await open(true);
    await expect(dialog).toContainText('this project');
    await input.fill('worktree');
    state.status = 503;
    await click('Search');
    await expect(dialog.getByRole('alert')).toContainText('try again');
    state.status = 200;
    const earlier = { sessionId: '', skip: 4 };
    state.view = { hits: [], next: earlier, partial: false };
    await click('Search');
    await expect(dialog).toContainText('No matches');
    state.view = { ...initial, hits: [{ ...hit, kind: 'requirement' }] };
    await click('Search earlier conversations');
    await expect(dialog).toContainText('Requirement');
    expect(sent.at(-1)).toEqual({ path, query: 'worktree', confirmed: true, cursor: earlier });
    state.sourceStatus = 409;
    await click('Open source');
    await expect(dialog.getByRole('alert')).toContainText('Source unavailable');
    await expect(dialog.getByText(hit.excerpt)).toHaveCount(0);
    await expect(input).toHaveValue('worktree');
    expect(sent.at(-1)).toEqual({ ...identity, path: path + '/source', confirmed: true });
    state.sourceStatus = 200;
    await click('Search');
    await click('Open source');
    await expect(page.getByText('/sessions/session-02/trace/run-01')).toBeVisible();
    expect(sent).toHaveLength(6);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('drop old excerpts on edits and ignore late verification after switching projects', async ({
  page,
}) => {
  const { open, dialog, input, sent, click, button, state, pageErrors, close } = await mount(page);
  let release: () => void = () => {};
  try {
    await open();
    await input.fill('隔离');
    await click('搜索');
    await expect(dialog.getByText(hit.excerpt)).toBeVisible();
    await input.fill('之前的决定');
    await expect(dialog.getByText(hit.excerpt)).toHaveCount(0);
    await expect(button('查更早一批')).toHaveCount(0);
    await click('搜索');
    state.wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    await click('查看来源');
    await expect.poll(() => sent.length).toBe(3);
    await page.evaluate("window.switchProject('beta')");
    await expect(dialog).toHaveCount(0);
    release();
    await expect.poll(() => page.evaluate('window.cached()')).toBe(0);
    await open();
    await expect(input).toHaveValue('');
    await expect(dialog.getByText(hit.excerpt)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  } finally {
    release();
    await close();
  }
});
