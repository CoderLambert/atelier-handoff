/**
 * @file 验证项目学习的费用确认、冲突替换、撤销和项目隔离。
 * @implementation 用本地 HTTP 替身检查双语工作流，模拟重新授权、并发过期及网关不可用。
 * @updated 2027-01-01T01:44:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';
import type { Page } from '@playwright/test';
import type { LearningView } from '@shared/memory/learning';

const entryCode = `
 import React,{useState} from 'react';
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
 createRoot(document.getElementById('app')).render(
   <QueryClientProvider client={client}><TooltipProvider><App/></TooltipProvider></QueryClientProvider>
 );
`;

const route = 'a'.repeat(64);
const initial: LearningView = {
  revision: 1,
  enabled: false,
  model: 'fixture-model',
  route,
  reauthorize: false,
  remaining: 4,
  choices: [],
  candidates: [],
};
const candidate: LearningView['candidates'][number] = {
  choice: 'chinese',
  sessions: 2,
  explicit: false,
  expiresAt: Date.now() + 86400000,
  signal: 'correction',
  conflict: 'english',
};
async function mount(page: Page, view: LearningView) {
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
      if (!url.pathname.endsWith('/memory-learning')) return sendJsonResponse(res, 404, {});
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
    await page.getByRole('menuitem', { name: english ? 'Project learning' : '项目学习' }).click();
    await expect(dialog).toBeVisible();
  }
  return { ...mounted, dialog, click, open, reads, writes, state };
}

test('load on demand, confirm model and budget before enabling, and disable without deleting choices', async ({
  page,
}) => {
  const { dialog, click, open, reads, writes, state, close, pageErrors } = await mount(
    page,
    initial,
  );
  try {
    await expect(page.getByRole('button', { name: '自动记忆' })).toBeVisible();
    expect(reads).toEqual([]);
    await open();
    await click('开启学习');
    for (const text of ['fixture-model', '费用', '240', '160', 'UTC', '4', '本项目'])
      await expect(dialog).toContainText(text);
    expect(writes).toEqual([]);
    await page.keyboard.press('Escape');
    await click('开启学习');
    state.view = { ...initial, revision: 2, enabled: true, choices: ['concise'] };
    await click('确认开启');
    await click('关闭学习');
    await expect(dialog).toContainText('已确认');
    state.view = { ...state.view, revision: 3, enabled: false };
    await click('确认关闭');
    await expect(dialog.getByText('回答简洁', { exact: true })).toBeVisible();
    expect(reads).toEqual(['/api/projects/alpha/memory-learning']);
    expect(writes).toEqual([
      { path: reads[0], action: 'enable', route, confirmed: true, revision: 1 },
      { path: reads[0], action: 'disable', confirmed: true, revision: 2 },
    ]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '自动记忆' })).toBeFocused();
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('accept a conflict after review, undo by correcting back, and forget the saved choice', async ({
  page,
}) => {
  const { dialog, click, open, writes, state, close, pageErrors } = await mount(page, {
    ...initial,
    enabled: true,
    choices: ['english'],
    candidates: [candidate],
  });
  try {
    await open();
    await expect(dialog).toContainText('2 个会话');
    await expect(dialog).toContainText('纠正');
    await click('采用');
    for (const text of ['替换', '默认用英文回答', '默认用中文回答', '30 天'])
      await expect(dialog).toContainText(text);
    expect(writes).toEqual([]);
    state.view = { ...initial, enabled: true, revision: 2, choices: ['chinese'] };
    await click('确认采用');
    await click('撤销');
    expect(writes[0]).toEqual({
      path: '/api/projects/alpha/memory-learning',
      revision: 1,
      action: 'accept',
      confirmed: true,
      choice: 'chinese',
      conflict: 'english',
    });
    state.view = { ...state.view, revision: 3, choices: ['english'] };
    await click('确认撤销');
    await click('忘记');
    await expect(dialog).toContainText('30');
    state.view = { ...state.view, revision: 4, choices: [] };
    await click('确认忘记');
    await expect(dialog.getByRole('button', { name: '忘记' })).toHaveCount(0);
    expect(
      writes.map(({ action, choice, replacement, revision }) => [
        action,
        choice,
        replacement,
        revision,
      ]),
    ).toEqual([
      ['accept', 'chinese', undefined, 1],
      ['correct', 'chinese', 'english', 2],
      ['forget', 'english', undefined, 3],
    ]);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('show personal fallback, reject stale authorization and reset the review on project switch', async ({
  page,
}) => {
  const { dialog, click, open, reads, writes, state, close, pageErrors } = await mount(page, {
    ...initial,
    enabled: true,
    candidates: [candidate],
  });
  try {
    await page.evaluate('window.english()');
    await open(true);
    await click('Accept');
    await expect(dialog).toContainText('personal preference');
    await click('Cancel');
    state.view = { ...initial, enabled: true, reauthorize: true };
    await click('Refresh');
    await click('Reauthorize');
    state.status = 409;
    await click('Confirm and enable');
    await expect(dialog.getByRole('alert')).toContainText('changed');
    state.view = {
      ...initial,
      route: null,
      model: null,
      choices: ['concise', 'english'],
      candidates: [],
    };
    await click('Refresh');
    await expect(dialog.getByRole('button', { name: 'Enable learning' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Correct', exact: true }).first().click();
    await dialog.getByRole('combobox').click();
    await expect(page.getByRole('option', { name: 'Reply in Chinese by default' })).toHaveCount(0);
    await page.getByRole('option', { name: 'Give detailed explanations' }).click();
    await page.evaluate("window.switchProject('beta')");
    await expect(dialog).toHaveCount(0);
    await open(true);
    await expect(dialog.getByRole('button', { name: 'Enable learning' })).toBeEnabled();
    expect(reads).toEqual([
      '/api/projects/alpha/memory-learning',
      '/api/projects/alpha/memory-learning',
      '/api/projects/alpha/memory-learning',
      '/api/projects/beta/memory-learning',
    ]);
    expect(writes).toHaveLength(1);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('dismiss an explicit suggestion and manually correct a saved preference without enabling new requests', async ({
  page,
}) => {
  const { dialog, click, open, writes, state, close, pageErrors } = await mount(page, {
    ...initial,
    enabled: true,
    choices: ['concise'],
    candidates: [{ ...candidate, explicit: true, sessions: 1, signal: 'request' }],
  });
  try {
    await open();
    await expect(dialog).toContainText('明确长期要求');
    await click('忽略');
    await expect(dialog).toContainText('30 天');
    state.view = { ...state.view, revision: 2, candidates: [] };
    await click('确认忽略');
    await click('纠正');
    await expect(dialog.getByRole('button', { name: '确认纠正' })).toBeDisabled();
    await dialog.getByRole('combobox').click();
    await page.getByRole('option', { name: '详细解释' }).click();
    state.view = { ...state.view, revision: 3, choices: ['detailed'] };
    await click('确认纠正');
    await expect(dialog.getByText('详细解释', { exact: true })).toBeVisible();
    expect(writes).toEqual([
      {
        action: 'dismiss',
        choice: 'chinese',
        revision: 1,
        confirmed: true,
        path: '/api/projects/alpha/memory-learning',
      },
      {
        action: 'correct',
        choice: 'concise',
        replacement: 'detailed',
        revision: 2,
        confirmed: true,
        path: '/api/projects/alpha/memory-learning',
      },
    ]);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});
