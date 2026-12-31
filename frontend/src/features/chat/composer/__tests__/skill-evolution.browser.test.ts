/**
 * @file 验证任务经验提炼 Skill 的审批、保护、版本与回滚。
 * @implementation 用本地 HTTP 替身检查双语工作流，验证编辑差异、目标保护、过期和跨项目切换。
 * @updated 2027-01-01T02:04:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';
import type { Page } from '@playwright/test';
import type { SkillEvolutionView } from '@shared/memory/skill-evolution';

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
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}}});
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

const key = 'a'.repeat(64);
const snapshot = 'b'.repeat(64);
const proposal: SkillEvolutionView['proposals'][number] = {
  key,
  name: 'build-check',
  kind: 'create',
  source: 'generated',
  description: 'Check a build before release.',
  version: 0,
  before: '',
  draft: 'Check the dependencies.',
  runs: ['run-one', 'run-two'],
};
const created: SkillEvolutionView['history'][number] = {
  id: 'item-1',
  name: proposal.name,
  version: 1,
  editable: true,
  archived: false,
  versions: [1],
  before: '',
  after: proposal.draft,
};
const initial: SkillEvolutionView = { revision: 2, snapshot, proposals: [proposal], history: [] };

async function mount(page: Page, view = initial) {
  const reads: string[] = [];
  const writes: Record<string, unknown>[] = [];
  const state = { view, status: 200, wait: Promise.resolve() };
  const mounted = await mountComponentBundle(page, {
    entryCode,
    htmlLang: 'zh',
    bodyHtml: '<div id="app"></div>',
    serveHttp: true,
    async onRequest(req, res, url) {
      if (url.pathname === '/api/bootstrap')
        return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
      if (url.pathname.endsWith('/memory-experience'))
        return sendJsonResponse(res, 200, { revision: 1, enabled: true, entries: [] });
      if (!url.pathname.endsWith('/memory-skills')) return sendJsonResponse(res, 404, {});
      if (req.method === 'GET') {
        reads.push(url.pathname + url.search);
        return sendJsonResponse(res, 200, state.view);
      }
      if (req.method === 'PUT') {
        writes.push({ path: url.pathname + url.search, ...(await readJsonBody(req)) });
        await state.wait;
        return sendJsonResponse(
          res,
          state.status,
          state.status === 400 ? { error: { code: 'MEMORY_SKILL_TEXT' } } : state.view,
        );
      }
      sendJsonResponse(res, 405, {});
    },
  });
  const dialog = page.getByRole('dialog');
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  const click = (name: string) => button(name).click();
  async function open(english = false) {
    if (english) await page.evaluate('window.english()');
    await page.getByRole('button', { name: english ? 'Automatic memory' : '自动记忆' }).click();
    await page.getByRole('menuitem', { name: english ? 'Task experience' : '任务经验' }).click();
    await expect(button(english ? 'Create skills' : '提炼 Skill')).toBeVisible();
    expect(reads).toHaveLength(0);
    await click(english ? 'Create skills' : '提炼 Skill');
    await expect(dialog).toHaveCount(1);
  }
  return { ...mounted, dialog, button, click, open, reads, writes, state };
}

test('preview edits and require fresh approval before publishing across projects or archiving', async ({
  page,
}) => {
  const { open, click, button, dialog, reads, writes, state, close, pageErrors } =
    await mount(page);
  try {
    await open();
    await click('查看建议');
    expect(reads).toEqual(['/api/projects/alpha/memory-skills?locale=zh']);
    for (const text of [
      'run-one',
      'run-two',
      '跨项目',
      '模型',
      '脚本',
      '权限',
      '网络地址',
      '私有路径',
    ])
      await expect(dialog).toContainText(text);
    const body = dialog.getByRole('textbox', { name: 'Skill 正文' });
    const confirm = button('确认创建');
    await expect(confirm).toBeDisabled();
    await dialog.getByRole('checkbox').click();
    await expect(confirm).toBeEnabled();
    await body.fill('Check the lockfile.');
    await expect(dialog.getByRole('table')).toContainText('Check the lockfile.');
    await expect(confirm).toBeDisabled();
    expect(writes).toEqual([]);
    await dialog.getByRole('checkbox').click();
    state.view = {
      ...initial,
      revision: 3,
      proposals: [],
      history: [{ ...created, after: 'Check the lockfile.' }],
    };
    await confirm.click();
    await click('查看版本');
    await expect(dialog).toContainText('归档');
    await expect(button('确认归档')).toBeDisabled();
    await dialog.getByRole('checkbox').click();
    state.view = {
      ...state.view,
      revision: 4,
      history: [{ ...created, editable: false, archived: true }],
    };
    await click('确认归档');
    await expect(dialog).toContainText('已归档');
    expect(writes).toEqual([
      {
        path: reads[0],
        action: 'approve',
        revision: 2,
        snapshot,
        confirmed: true,
        global: true,
        key,
        body: 'Check the lockfile.',
      },
      {
        path: reads[0],
        action: 'undo',
        revision: 3,
        snapshot,
        confirmed: true,
        global: true,
        id: created.id,
      },
    ]);
    await click('返回任务经验');
    await expect(dialog).toHaveCount(1);
    await expect(button('提炼 Skill')).toBeVisible();
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('protect an existing manual skill and allow rejection without authorizing a write to the library', async ({
  page,
}) => {
  const { open, click, button, dialog, writes, state, close, pageErrors } = await mount(page, {
    ...initial,
    proposals: [{ ...proposal, kind: 'protected', source: 'manual' }],
  });
  try {
    await open(true);
    await click('Review proposal');
    await expect(dialog).toContainText('Manually maintained');
    await expect(dialog).toContainText('append');
    await click('Copy suggestion');
    expect(await page.evaluate('window.copied')).toBe(proposal.draft);
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(button('Confirm update')).toHaveCount(0);
    await expect(button('Confirm creation')).toHaveCount(0);
    await click('Reject');
    expect(writes).toHaveLength(0);
    state.view = { ...initial, proposals: [] };
    await click('Confirm rejection');
    await expect(dialog).toContainText('No proposals');
    expect(writes).toEqual([
      {
        path: '/api/projects/alpha/memory-skills?locale=en',
        action: 'reject',
        revision: 2,
        snapshot,
        key,
        confirmed: true,
      },
    ]);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('keep a stale edit for inspection and never send it after a project switch', async ({
  page,
}) => {
  const { open, click, button, dialog, writes, state, close, pageErrors } = await mount(page, {
    ...initial,
    proposals: [{ ...proposal, kind: 'update', version: 1, before: 'Previous text.' }],
  });
  try {
    await open();
    await click('查看建议');
    await expect(dialog.getByRole('table')).toContainText('Previous text.');
    await dialog.getByRole('textbox').fill('Later text.');
    await page.keyboard.press('Escape');
    await click('继续编辑');
    await dialog.getByRole('checkbox').click();
    state.status = 409;
    await click('确认更新');
    await expect(dialog.getByRole('alert')).toContainText('变化');
    await expect(dialog.getByRole('textbox')).toHaveValue('Later text.');
    await expect(button('确认更新')).toBeDisabled();
    await page.evaluate("window.switchProject('beta')");
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(1);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('restore the prior version with the reverse diff and protect manual changes from undo', async ({
  page,
}) => {
  const latest = {
    ...created,
    version: 2,
    versions: [1, 2],
    before: 'Earlier body.',
    after: 'Current body.',
  };
  const { open, click, button, dialog, writes, state, close, pageErrors } = await mount(page, {
    ...initial,
    proposals: [],
    history: [latest],
  });
  try {
    await open(true);
    await click('View versions');
    const table = dialog.getByRole('table');
    await expect(table.getByRole('row').filter({ hasText: 'Current body.' })).toContainText('−');
    await expect(table.getByRole('row').filter({ hasText: 'Earlier body.' })).toContainText('+');
    await dialog.getByRole('checkbox').click();
    state.view = { ...initial, proposals: [], history: [{ ...created, editable: false }] };
    await click('Confirm undo');
    await click('View versions');
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(button('Confirm undo')).toHaveCount(0);
    await expect(button('Confirm archive')).toHaveCount(0);
    expect(writes).toHaveLength(1);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('retain rejected text for correction and bind an in-flight update to its original language', async ({
  page,
}) => {
  const { open, click, button, dialog, reads, writes, state, close, pageErrors } = await mount(
    page,
    {
      ...initial,
      proposals: [{ ...proposal, kind: 'update', version: 1, before: 'Old version.' }],
    },
  );
  let release: () => void = () => {};
  try {
    await open();
    await click('查看建议');
    const body = dialog.getByRole('textbox');
    await body.fill('Rejected example.');
    await dialog.getByRole('checkbox').click();
    state.status = 400;
    await click('确认更新');
    await expect(dialog.getByRole('alert')).toContainText('敏感信息');
    await expect(body).toHaveValue('Rejected example.');
    await expect(button('确认更新')).toBeDisabled();
    await body.fill('Verify the build.');
    await dialog.getByRole('checkbox').click();
    state.status = 200;
    state.wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    await click('确认更新');
    await expect.poll(() => writes.length).toBe(2);
    await page.evaluate('window.english()');
    await expect(button('Confirm update')).toBeDisabled();
    expect(reads).toHaveLength(1);
    expect(writes.map((write) => write.path)).toEqual([reads[0], reads[0]]);
    state.view = { ...initial, revision: 3, proposals: [], history: [created] };
    release();
    await expect(button('View versions')).toBeVisible();
    expect(reads.at(-1)).toContain('locale=en');
    expect(pageErrors).toEqual([]);
  } finally {
    release();
    await close();
  }
});
