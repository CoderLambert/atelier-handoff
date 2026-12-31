/**
 * @file 验证知识整理的按需读取、只读建议及全局变更授权。
 * @implementation 用本地 HTTP 替身检查双语工作流，覆盖保护、归档、恢复、权限失效和跨项目切换。
 * @updated 2027-01-01T02:18:30+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';
import type { Page } from '@playwright/test';
import type { CuratorView } from '@shared/memory/curator';

const entryCode = `
 import React,{useState} from 'react';
 import {createRoot} from 'react-dom/client';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {TooltipProvider} from '@components/ui/tooltip';
 import {uiI18n} from '@/i18n';
 import {MemoryPauseMenu} from '@features/chat/composer/memory-pause-menu';
 import {memoryKeys} from '@/use-query/memory/keys';
 import {extensionKeys,globalSkillScope} from '@/use-query/extensions/keys';
 import {skillInheritanceKeys} from '@/use-query/skill-inheritance/keys';
 const client=new QueryClient();
 const catalogs=[extensionKeys.list(globalSkillScope),skillInheritanceKeys.view(globalSkillScope),memoryKeys.skills('alpha','zh'),memoryKeys.skills('beta','en')];
 for(const key of catalogs)client.setQueryData(key,[]);
 window.invalidateCount=()=>catalogs.filter(key=>client.getQueryState(key)?.isInvalidated).length;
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

const snapshot = 'a'.repeat(64);
const skill: CuratorView['skills'][number] = {
  id: 'skill-one',
  name: 'atelier-build',
  version: 2,
  archived: false,
  pinned: false,
  managed: true,
  uses: 2,
  lastUsedAt: Date.now() - 100 * 86400000,
  idle: true,
  body: 'Check the dependency list.',
};
const initial: CuratorView = {
  revision: 1,
  snapshot,
  available: true,
  partial: false,
  findings: [],
  experiences: [],
  skills: [],
};
async function mount(page: Page, view: CuratorView) {
  const reads: string[] = [];
  const writes: Record<string, unknown>[] = [];
  const state = { view, status: 200, readStatus: 200 };
  const mounted = await mountComponentBundle(page, {
    entryCode,
    htmlLang: 'zh',
    bodyHtml: '<div id="app"></div>',
    serveHttp: true,
    async onRequest(req, res, url) {
      if (url.pathname === '/api/bootstrap')
        return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
      if (!url.pathname.endsWith('/memory-curator')) return sendJsonResponse(res, 404, {});
      if (req.method === 'GET') {
        reads.push(url.pathname);
        return sendJsonResponse(
          res,
          state.readStatus,
          url.pathname.includes('beta') ? initial : state.view,
        );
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
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  const click = (name: string) => button(name).click();
  async function open(english = false) {
    await page.getByRole('button', { name: english ? 'Automatic memory' : '自动记忆' }).click();
    await page.getByRole('menuitem', { name: english ? 'Knowledge review' : '知识整理' }).click();
    await expect(dialog).toBeVisible();
  }
  return { ...mounted, dialog, button, click, open, reads, writes, state };
}

test('inspect project-only findings and unavailable experience sources without offering automatic edits', async ({
  page,
}) => {
  const { dialog, open, reads, writes, close, pageErrors } = await mount(page, {
    ...initial,
    partial: true,
    findings: [
      { kind: 'merge', left: 'Rule A', right: 'Rule B', pinned: true },
      { kind: 'conflict', left: 'Rule C', right: 'Rule D', pinned: false },
      { kind: 'duplicate', left: 'Skill E', right: 'Skill F', pinned: false },
    ],
    experiences: [
      { sessionId: 'chat-one', runId: 'run-one', verifiedAt: Date.now(), status: 'missing' },
    ],
    skills: [{ ...skill, managed: false, body: '' }],
  });
  try {
    await expect(page.getByRole('button', { name: '自动记忆' })).toBeVisible();
    expect(reads).toEqual([]);
    await open();
    for (const text of [
      '仅检查',
      '合并',
      '冲突',
      '重复',
      '置顶',
      '原编辑器',
      'Rule A',
      'Rule D',
      'Skill F',
      'chat-one',
      'run-one',
      '来源不可用',
      '仅本项目',
      '90 天',
      '2 次',
      '只读',
    ])
      await expect(dialog).toContainText(text);
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: /固定保护|归档|恢复|自动合并/ })).toHaveCount(
      0,
    );
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '自动记忆' })).toBeFocused();
    expect(reads).toEqual(['/api/projects/alpha/memory-curator']);
    expect(writes).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('pin, unpin, archive and restore only the reviewed snapshot and refresh library and proposal caches', async ({
  page,
}) => {
  const { dialog, open, button, click, writes, state, close, pageErrors } = await mount(page, {
    ...initial,
    skills: [skill],
  });
  try {
    await page.evaluate('window.english()');
    await open(true);
    const checkbox = dialog.getByRole('checkbox');
    async function change(label: string, confirm: string, next: typeof skill) {
      await click(label);
      await expect(dialog).toContainText(skill.body);
      await expect(dialog).toContainText('all projects');
      await expect(button(confirm)).toBeDisabled();
      await checkbox.click();
      const count = writes.length;
      state.view = {
        ...state.view,
        revision: state.view.revision + 1,
        snapshot: String(count + 1).repeat(64),
        skills: [next],
      };
      await click(confirm);
      await expect(checkbox).toHaveCount(0);
      await expect(dialog.getByText(skill.body)).toHaveCount(0);
      expect(writes).toHaveLength(count + 1);
    }
    await change('Pin', 'Confirm pin', { ...skill, pinned: true });
    await expect(button('Archive')).toHaveCount(0);
    await expect(button('Restore')).toHaveCount(0);
    expect(await page.evaluate('window.invalidateCount()')).toBe(4);
    await change('Unpin', 'Confirm unpin', skill);
    await change('Archive', 'Confirm archive', { ...skill, archived: true });
    await expect(button('Archive')).toHaveCount(0);
    await expect(button('Pin')).toHaveCount(0);
    await change('Restore', 'Confirm restore', skill);
    await expect(button('Pin')).toBeVisible();
    expect(writes).toEqual(
      ['pin', 'unpin', 'archive', 'restore'].map((action, index) => ({
        action,
        snapshot: index ? String(index).repeat(64) : snapshot,
        revision: index + 1,
        confirmed: true,
        global: true,
        id: skill.id,
        path: '/api/projects/alpha/memory-curator',
      })),
    );
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('refetch after a conflict and network error, drop stale plugin findings, and cancel approval on project switch', async ({
  page,
}) => {
  const { open, button, dialog, click, reads, writes, state, close, pageErrors } = await mount(
    page,
    {
      ...initial,
      findings: [{ kind: 'merge', left: 'Restricted', right: 'Other', pinned: false }],
      skills: [skill],
    },
  );
  try {
    await open();
    await click('归档');
    await dialog.getByRole('checkbox').click();
    await page.keyboard.press('Escape');
    await expect(dialog.getByText(skill.body)).toHaveCount(0);
    await click('归档');
    await expect(button('确认归档')).toBeDisabled();
    await dialog.getByRole('checkbox').click();
    state.status = 409;
    await click('确认归档');
    await expect(dialog.getByRole('alert')).toContainText('变化');
    await expect(dialog.getByText('Restricted')).toHaveCount(0);
    await expect(dialog.getByText(skill.body)).toHaveCount(0);
    state.readStatus = 503;
    await click('刷新');
    await expect(dialog.getByRole('alert')).toContainText('重试');
    state.readStatus = 200;
    state.view = { ...initial, available: false, revision: 2, skills: [skill] };
    await click('刷新');
    await expect(dialog).toContainText('插件不可用');
    await click('固定保护');
    await dialog.getByRole('checkbox').click();
    await page.evaluate("window.switchProject('beta')");
    await expect(dialog).toHaveCount(0);
    await open();
    await expect(dialog).toContainText('暂无');
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    expect(writes).toHaveLength(1);
    expect(reads.at(-1)).toBe('/api/projects/beta/memory-curator');
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});
