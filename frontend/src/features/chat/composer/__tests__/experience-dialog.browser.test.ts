/**
 * @file 验证任务经验的启停、来源复查和失效处理。
 * @implementation 用本地 HTTP 替身检查双语工作流，验证轨迹跳转、环境变化和跨项目切换。
 * @updated 2027-01-01T02:11:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';
import type { Page } from '@playwright/test';
import type { ExperienceView } from '@shared/memory/experience';

const entryCode = `
 import React,{useState} from 'react';
 import {createRootRoute,createRoute,createRouter,createMemoryHistory,RouterProvider} from '@tanstack/react-router';
 import {createRoot} from 'react-dom/client';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {TooltipProvider} from '@components/ui/tooltip';
 import {uiI18n} from '@/i18n';
 import {MemoryPauseMenu} from '@features/chat/composer/memory-pause-menu';
 const client=new QueryClient();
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

const initial: ExperienceView = { revision: 1, enabled: false, entries: [] };
const entry: ExperienceView['entries'][number] = {
  id: 'sample',
  runId: 'run-17',
  sessionId: 'session-29',
  confirmed: false,
  status: 'current',
  manager: 'pnpm',
  check: 'build',
  cause: 'dependencies',
  repair: 'install',
  failureId: 'tool-failed',
  repairId: 'tool-fixed',
  verificationId: 'tool-verified',
  verifiedAt: Date.now() - 10000,
};
async function mount(page: Page, view: ExperienceView) {
  const reads: string[] = [];
  const writes: Record<string, unknown>[] = [];
  const state = { view, status: 200 };
  const mounted = await mountComponentBundle(page, {
    entryCode,
    htmlLang: 'zh',
    bodyHtml: '<div id="app"></div>',
    serveHttp: true,
    async onRequest(req, res, url) {
      if (url.pathname === '/api/bootstrap')
        return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
      if (!url.pathname.endsWith('/memory-experience')) return sendJsonResponse(res, 404, {});
      if (req.method === 'GET') {
        reads.push(url.pathname);
        return sendJsonResponse(res, 200, url.pathname.includes('beta') ? initial : state.view);
      }
      if (req.method === 'PUT') {
        const body = await readJsonBody(req);
        writes.push({ path: url.pathname, ...body });
        return sendJsonResponse(res, state.status, state.view);
      }
      sendJsonResponse(res, 405, {});
    },
  });
  const dialog = page.getByRole('dialog');
  const click = (name: string) => dialog.getByRole('button', { name, exact: true }).click();
  async function open(english = false) {
    await page.getByRole('button', { name: english ? 'Automatic memory' : '自动记忆' }).click();
    await page.getByRole('menuitem', { name: english ? 'Task experience' : '任务经验' }).click();
    await expect(dialog).toBeVisible();
  }
  return { ...mounted, dialog, click, open, reads, writes, state };
}

test('open on demand, inspect evidence, accept only after review and independently disable or forget', async ({
  page,
}) => {
  const { dialog, click, open, reads, writes, state, pageErrors, close } = await mount(
    page,
    initial,
  );
  try {
    await expect(page.getByRole('button', { name: '自动记忆' })).toBeVisible();
    expect(reads).toEqual([]);
    await open();
    await click('开启复盘');
    await expect(dialog).toContainText('不额外调用模型');
    await expect(dialog).toContainText('本项目');
    expect(writes).toHaveLength(0);
    state.view = { revision: 2, enabled: true, entries: [] };
    await click('确认开启');
    await expect(dialog).toContainText('暂无');
    state.view = { revision: 3, enabled: true, entries: [entry] };
    await click('刷新');
    await click('核实并采用');
    for (const text of [
      '因果',
      'pnpm',
      'build',
      '依赖',
      '安装',
      'run-17',
      'session-29',
      'tool-failed',
      'tool-fixed',
      'tool-verified',
      '发送给模型',
    ])
      await expect(dialog).toContainText(text);
    await page.keyboard.press('Escape');
    expect(writes).toHaveLength(1);
    await click('核实并采用');
    state.view = { revision: 4, enabled: true, entries: [{ ...entry, confirmed: true }] };
    await click('确认采用');
    await click('关闭复盘');
    state.view = { ...state.view, revision: 5, enabled: false };
    await click('确认关闭');
    await click('忘记');
    state.view = { revision: 6, enabled: false, entries: [] };
    await click('确认忘记');
    await expect(dialog).toContainText('暂无');
    expect(reads).toEqual(Array(2).fill('/api/projects/alpha/memory-experience'));
    expect(writes).toEqual([
      { action: 'enable', revision: 1, confirmed: true, path: reads[0] },
      { action: 'accept', revision: 3, id: entry.id, confirmed: true, path: reads[0] },
      { action: 'disable', revision: 4, confirmed: true, path: reads[0] },
      { action: 'forget', revision: 5, id: entry.id, confirmed: true, path: reads[0] },
    ]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '自动记忆' })).toBeFocused();
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('explain unavailable evidence and allow rejection without reuse', async ({ page }) => {
  const { dialog, click, open, writes, state, pageErrors, close } = await mount(page, {
    revision: 5,
    enabled: true,
    entries: [
      { ...entry, status: 'missing' },
      { ...entry, id: 'expired', status: 'expired', confirmed: true },
      { ...entry, id: 'changed', status: 'changed', confirmed: true },
    ],
  });
  try {
    await page.evaluate('window.english()');
    await open(true);
    for (const text of ['Source unavailable', '90 days', 'Environment changed'])
      await expect(dialog).toContainText(text);
    await expect(dialog.getByRole('button', { name: 'Review and accept' })).toHaveCount(0);
    await click('Reject');
    state.view = { ...state.view, revision: 6, entries: state.view.entries.slice(1) };
    await click('Confirm rejection');
    await expect(dialog.getByRole('button', { name: 'Forget' })).toHaveCount(2);
    expect(writes).toEqual([
      {
        action: 'dismiss',
        id: entry.id,
        confirmed: true,
        revision: 5,
        path: '/api/projects/alpha/memory-experience',
      },
    ]);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('block outdated acceptance, refetch explicitly and discard confirmation when the project changes', async ({
  page,
}) => {
  const { dialog, click, open, reads, writes, state, pageErrors, close } = await mount(page, {
    revision: 3,
    enabled: true,
    entries: [entry],
  });
  try {
    await open();
    await click('核实并采用');
    state.status = 409;
    await click('确认采用');
    await expect(dialog.getByRole('alert')).toContainText('刷新');
    await expect(dialog.getByRole('button', { name: '核实并采用' })).toBeDisabled();
    state.view = { revision: 4, enabled: true, entries: [{ ...entry, status: 'changed' }] };
    await click('刷新');
    await expect(dialog).toContainText('环境已变化');
    await click('拒绝');
    await page.evaluate("window.switchProject('beta')");
    await expect(dialog).toHaveCount(0);
    await open();
    await expect(dialog.getByRole('button', { name: '开启复盘' })).toBeEnabled();
    expect(reads).toEqual([
      '/api/projects/alpha/memory-experience',
      '/api/projects/alpha/memory-experience',
      '/api/projects/beta/memory-experience',
    ]);
    expect(writes).toHaveLength(1);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('review existing evidence manually without enabling future collection or automatic use', async ({
  page,
}) => {
  const { dialog, click, open, writes, state, pageErrors, close } = await mount(page, {
    ...initial,
    entries: [entry],
  });
  try {
    await open();
    await dialog.getByText('查看来源').click();
    await expect(dialog.getByText('tool-failed')).toBeVisible();
    await expect(dialog.getByRole('button', { name: '核实并采用' })).toBeEnabled({ timeout: 1400 });
    await click('核实并采用');
    state.view = { ...initial, revision: 2, entries: [{ ...entry, confirmed: true }] };
    await click('确认采用');
    await expect(dialog.getByText('已确认', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: '查看原任务执行轨迹' })).toHaveCount(0);
    await expect(dialog.getByText('复盘已关闭')).toBeVisible();
    expect(writes).toEqual([
      {
        action: 'accept',
        revision: 1,
        id: entry.id,
        confirmed: true,
        path: '/api/projects/alpha/memory-experience',
      },
    ]);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('review links directly to the session and run trace without accepting', async ({ page }) => {
  const { open, click, writes, close } = await mount(page, {
    ...initial,
    enabled: true,
    entries: [entry],
  });
  try {
    await open();
    await click('核实并采用');
    await click('查看原任务执行轨迹');
    await expect(page.getByText('/sessions/session-29/trace/run-17')).toBeVisible();
    expect(writes).toEqual([]);
  } finally {
    await close();
  }
});
