/**
 * @file 验证宿主规则复核的发送确认、证据复查、取消和过期保护。
 * @implementation 使用隔离工作台上下文与 HTTP 替身，核对仅明确授权才复核且不代替外层表单提交。
 * @updated 2027-01-01T01:32:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';
import type { Page } from '@playwright/test';

const entryCode = `
 import React, {useState} from 'react';
 import {createRoot} from 'react-dom/client';
 import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
 import {uiI18n} from '@/i18n';
 import {workbenchPluginBridge} from '@/app/plugins/host-sdk/workbench-bridge';
 import Panel from '@/app/plugins/host-sdk/rule-review/panel';
 const client=new QueryClient();
 window.project='alpha';
 window.session='s1';
 window.english=()=>uiI18n.changeLanguage('en');
 workbenchPluginBridge.register({getActiveProjectId:()=>window.project,getActiveSessionId:()=>window.session});
 window.submitted=0;
 function App(){
   const [content,setContent]=useState('Draft rule');
   const [note,setNote]=useState(false);
   window.edit=setContent;
   return <form onSubmit={event=>{event.preventDefault();window.submitted++}}>
      <Panel projectId="alpha" title="Test rule" content={content} disabled={false}
        bindGuard={guard=>{window.guard=guard}}
        onApply={(value,asNote)=>{setContent(value);setNote(asNote)}}/>
      <output>{content} {String(note)}</output>
    </form>
 }
 createRoot(document.getElementById('app')).render(<QueryClientProvider client={client}><App/></QueryClientProvider>);
`;
const preview = {
  revision: 'a'.repeat(64),
  model: 'test-model',
  sensitive: false,
  partial: true,
  evidence: [
    {
      id: 'e1',
      kind: 'scoped',
      scope: 'conditional',
      source: '.claude/rules/frontend.md',
      line: 9,
      paths: ['frontend/**'],
      excerpt: 'Check the UI.',
    },
  ],
};
const result = {
  revision: preview.revision,
  suggestion: 'Check the specific UI.',
  findings: [{ evidenceId: 'e1', relation: 'overlap', explanation: 'Only front-end changes.' }],
};

async function mount(page: Page) {
  const reads: Record<string, unknown>[] = [];
  const sends: Record<string, unknown>[] = [];
  const fixture = {
    preview: { ...preview },
    readStatus: 200,
    status: 200,
    wait: Promise.resolve(),
    result: { ...result },
  };
  const mounted = await mountComponentBundle(page, {
    entryCode,
    htmlLang: 'zh',
    bodyHtml: '<div id="app"></div>',
    serveHttp: true,
    async onRequest(req, res, url) {
      if (url.pathname === '/api/bootstrap')
        return sendJsonResponse(res, 200, { csrfToken: 'fixture' });
      if (req.method === 'POST' && url.pathname === '/api/projects/alpha/memory-review/preview') {
        reads.push(await readJsonBody(req));
        return sendJsonResponse(res, fixture.readStatus, fixture.preview);
      }
      if (req.method === 'POST' && url.pathname === '/api/projects/alpha/memory-review/analyze') {
        sends.push(await readJsonBody(req));
        await fixture.wait;
        if (!res.destroyed) sendJsonResponse(res, fixture.status, fixture.result);
        return;
      }
      sendJsonResponse(res, 404, {});
    },
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  return { fixture, reads, sends, button, ...mounted };
}

test('review once after explicit consent and recheck original evidence before applying and saving', async ({
  page,
}) => {
  const { button, reads, sends, close, fixture, pageErrors } = await mount(page);
  try {
    await button('AI 复核规则').click();
    for (const text of [
      '.claude/rules/frontend.md:9',
      'frontend/**',
      'Check the UI.',
      'test-model',
      '费用',
      '条件',
    ])
      await expect(page.getByText(text, { exact: false }).first()).toBeVisible();
    expect(reads).toEqual([
      { sessionId: 's1', title: 'Test rule', content: 'Draft rule', locale: 'zh' },
    ]);
    expect(sends).toEqual([]);
    await button('确认发送并复核一次').click();
    await expect(page.getByText('范围重叠')).toBeVisible();
    await expect(page.getByText('Only front-end changes.')).toBeVisible();
    await expect(button('确认发送并复核一次')).toHaveCount(0);
    expect(sends).toEqual([{ draft: reads[0], revision: preview.revision, confirmed: true }]);
    await page.getByRole('textbox').fill('My edited suggestion');
    await button('仅存笔记').click();
    await expect(page.locator('output')).toHaveText('My edited suggestion true');
    expect(reads).toHaveLength(2);
    expect(await page.evaluate('window.guard()')).toBe(true);
    await page.evaluate("window.edit('Adjusted after adoption')");
    fixture.preview.revision = 'b'.repeat(64);
    expect(await page.evaluate('window.guard()')).toBe(false);
    await expect(page.getByRole('alert')).toContainText('过期');
    expect(reads).toEqual(Array(4).fill(reads[0]));
    await button('放弃建议并恢复原文').click();
    await expect(page.locator('output')).toHaveText('Draft rule false');
    expect(await page.evaluate('window.guard')).toBeNull();
    expect(await page.evaluate('window.submitted')).toBe(0);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('keep local preview private when sensitive or empty and never retry analysis automatically', async ({
  page,
}) => {
  const { button, fixture, sends, close, pageErrors } = await mount(page);
  try {
    await page.evaluate('window.english()');
    fixture.preview.sensitive = true;
    await button('Review rule with AI').click();
    await expect(page.getByText(/sensitive/i)).toBeVisible();
    await expect(button('Send and review once')).toHaveCount(0);
    fixture.preview = { ...preview, evidence: [] };
    await button('Refresh preview').click();
    await expect(page.getByText(/No relevant evidence/)).toBeVisible();
    expect(sends).toHaveLength(0);
    fixture.preview = { ...preview };
    fixture.status = 503;
    await button('Refresh preview').click();
    await button('Send and review once').click();
    await expect(page.getByRole('alert')).toBeVisible();
    expect(sends).toHaveLength(1);
    fixture.status = 409;
    await button('Refresh preview').click();
    await button('Send and review once').click();
    await expect(page.getByRole('alert')).toContainText('out of date');
    expect(sends).toHaveLength(2);
    await button('Cancel').click();
    await expect(button('Review rule with AI')).toBeVisible();
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('reject a new session or project and a changed revision before adoption', async ({ page }) => {
  const { button, fixture, sends, close, pageErrors } = await mount(page);
  try {
    await button('AI 复核规则').click();
    await expect(button('确认发送并复核一次')).toBeVisible();
    await page.evaluate("window.session='s2'");
    await button('确认发送并复核一次').click();
    await expect(page.getByRole('alert')).toBeVisible();
    expect(sends).toHaveLength(0);
    await button('刷新预览').click();
    await button('确认发送并复核一次').click();
    await expect(button('采用建议')).toBeVisible();
    fixture.preview.revision = 'c'.repeat(64);
    await button('采用建议').click();
    await expect(page.getByRole('alert')).toContainText('过期');
    await button('刷新预览').click();
    await expect(button('确认发送并复核一次')).toBeVisible();
    await page.evaluate("window.project='beta'");
    await button('确认发送并复核一次').click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.locator('output')).toHaveText('Draft rule false');
    expect(sends).toHaveLength(1);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('cancel or edit while the model is pending without allowing late replies to apply', async ({
  page,
}) => {
  const { button, fixture, sends, close, pageErrors } = await mount(page);
  let release: () => void = () => {};
  try {
    for (const action of ['cancel', 'edit']) {
      fixture.wait = new Promise<void>((resolve) => {
        release = resolve;
      });
      await button('AI 复核规则').click();
      await button('确认发送并复核一次').click();
      await expect.poll(() => sends.length).toBe(action === 'cancel' ? 1 : 2);
      if (action === 'cancel') await button('取消').click();
      else await page.evaluate("window.edit('Later edit')");
      await expect(button('AI 复核规则')).toBeVisible();
      release();
      await expect(button('采用建议')).toHaveCount(0);
    }
    await expect(page.locator('output')).toHaveText('Later edit false');
    expect(pageErrors).toEqual([]);
  } finally {
    release();
    await close();
  }
});

test('retain edits when the local recheck fails and never repeat the model call', async ({
  page,
}) => {
  const { button, fixture, sends, close, pageErrors } = await mount(page);
  try {
    await button('AI 复核规则').click();
    await button('确认发送并复核一次').click();
    await page.getByRole('textbox').fill('Keep my edits');
    fixture.readStatus = 503;
    await button('采用建议').click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveValue('Keep my edits', { timeout: 1500 });
    fixture.readStatus = 200;
    await button('采用建议').click();
    await expect(page.locator('output')).toHaveText('Keep my edits false');
    expect(sends).toHaveLength(1);
    await page.evaluate("window.session='s2'");
    expect(await page.evaluate('window.guard()')).toBe(false);
    expect(pageErrors).toEqual([]);
  } finally {
    await close();
  }
});

test('reject an unbound finding and discard analysis returned to a different session', async ({
  page,
}) => {
  const { button, fixture, sends, close, pageErrors } = await mount(page);
  let release: () => void = () => {};
  try {
    fixture.result = {
      ...result,
      findings: [{ evidenceId: 'unknown', relation: 'conflict', explanation: 'Invented source.' }],
    };
    await button('AI 复核规则').click();
    await button('确认发送并复核一次').click();
    await expect(page.getByRole('alert')).toContainText('无法与证据对应');
    await expect(page.getByText('Invented source.')).toHaveCount(0);
    fixture.result = result;
    fixture.wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    await button('刷新预览').click();
    await button('确认发送并复核一次').click();
    await expect.poll(() => sends.length).toBe(2);
    await page.evaluate("window.session='s2'");
    release();
    await expect(page.getByRole('alert')).toContainText('会话已切换');
    await expect(button('采用建议')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  } finally {
    release();
    await close();
  }
});
