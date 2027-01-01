/**
 * @file 验证桌面规划的编辑器、快照、评审及修订预览。
 * @implementation 使用真实 React、Lexical 和工作区面板验证窄栏输入布局、命令入口、草稿隔离及服务端规划和评审状态。
 * @updated 2027-01-01T18:02:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Route } from '@playwright/test';
import type { Snapshot } from '@/api/types';
import type { Draft, Run } from '@shared/types';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT, mountComponentBundle } from '#e2e/drivers/component-bundle.js';

const at = '2026-11-30T00:00:00.000Z';
const version = '22222222-2222-4222-8222-222222222222';
const first = '11111111-1111-4111-8111-111111111111';
const second = '33333333-3333-4333-8333-333333333333';
const legacy = '44444444-4444-4444-8444-444444444444';

const draft: Draft = {
  text: 'recover this draft',
  mode: 'edit',
  contextPaths: [],
  attachmentIds: [],
  extensionSelections: [],
};

const run: Run = {
  id: 'run',
  sessionId: 'one',
  projectId: 'project',
  prompt: draft.text,
  status: 'running',
  mode: 'readonly',
  createdAt: at,
  startedAt: at,
  endedAt: null,
  reason: null,
  error: null,
  retryOf: null,
  contextPaths: [],
  attachmentIds: [],
  plan: [],
  usage: null,
  config: { gateway: 'http://fixture.test', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
  contextUsage: {
    capturedAt: at,
    sdkSessionId: 'fixture-sdk',
    model: 'fixture',
    usedTokens: 1000,
    windowTokens: 8000,
    categories: [],
    requestUsage: null,
  },
  livePlan: {
    phase: 'planning',
    revisions: [
      { revision: first, title: 'Initial steps', state: 'revised', createdAt: at },
      { revision: second, title: 'Safer steps', state: 'review', createdAt: at },
    ],
  },
};

function snapshot(id: string, content: Draft): Snapshot {
  return {
    cursor: 0,
    session: {
      id,
      projectId: 'project',
      title: id,
      status: 'active',
      sdkSessionId: 'fixture-sdk',
      createdAt: at,
      updatedAt: at,
      draft: content,
    },
    project: {
      id: 'project',
      name: 'fixture',
      path: '/fixture',
      branch: '',
      available: true,
      createdAt: at,
    },
    runs: [
      {
        ...run,
        id: `previous-${id}`,
        sessionId: id,
        status: 'completed',
        endedAt: at,
        livePlan: undefined,
      },
    ],
    messages: [],
    tools: [],
    permissions: [],
    events: [],
    attachments: [],
    artifacts: [],
    subagents: [],
  };
}

const reply = (route: Route, json: unknown, status = 200) => route.fulfill({ status, json });

function responseGate() {
  let resolve: () => void = () => {
    throw new Error('Response gate not initialized');
  };
  const promise = new Promise<void>((unblock) => {
    resolve = unblock;
  });
  return { promise, resolve };
}

const ENTRY_CODE = `
  import React, { useRef, useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { Provider } from 'react-redux';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import {
    createMemoryHistory,
    createRootRoute,
    createRouter,
    RouterProvider,
  } from '@tanstack/react-router';
  import { TooltipProvider } from '@components/ui/tooltip';
  import Chat from '@features/chat';
  import { store } from '@/app/store';
  import { readDraft, updateDraft, submitDraft } from '@/app/drafts';
  import { useWorkspacePanel } from '@/app/panels/use-workspace-panel';
  import { WorkspaceRightPanel } from '@/app/panels/workspace-right-panel';
  import { api } from '@/api/client';
  import { commandError } from '@features/chat/commands/errors';
  import { uiI18n, useUiTranslation } from '@/i18n';
  import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';
  import { sessionKeys } from '@/use-query/sessions/keys';

  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  function Fixture() {
    const [sessionId, select] = useState('one');
    const [notice, setNotice] = useState('');
    const [sideChatOpen, setSideChatOpen] = useState(false);
    const sideChatTrigger = useRef(null);
    const [, refresh] = useState(0);
    const { t } = useUiTranslation('chat');
    const { data: snap } = useSessionSnapshot(sessionId);
    const panel = useWorkspacePanel({
      sessionId,
      snapshot: snap,
      width: 1280,
      autoPreviewPlans: true,
    });
    window.fixture = {
      select,
      refresh: () => query.invalidateQueries({ queryKey: sessionKeys.snapshot(sessionId) }),
      locale: (locale) => uiI18n.changeLanguage(locale),
    };
    if (!snap) return null;
    const getDraft = () => readDraft(sessionId, snap.session.draft);
    const send = () =>
      submitDraft(
        sessionId,
        snap.session.draft,
        ({ body }) => api('/api/sessions/' + sessionId + '/messages', { method: 'POST', body }),
        false,
        'fixture',
        false,
        undefined,
        {
          expectedVersion: snap.session.planMode?.version ?? null,
          planning: (snap.session.planMode?.pending ?? snap.session.planMode?.mode) === 'on',
        },
      ).catch((error) => setNotice(commandError(error, 'unexpected error', t)));
    const layout = {
      expanded: panel.fullWindow,
      expandable: true,
      onRequestHide: () => panel.collapseRight(),
      onRequestExpand: panel.toggleExpanded,
    };
    return (
      <>
        {notice ? <p role="alert">{notice}</p> : null}
        <Chat
          snapshot={snap}
          draft={getDraft()}
          getDraft={getDraft}
          desktopCommands
          sideChatToggle={{
            pressed: sideChatOpen,
            disabled: false,
            triggerRef: sideChatTrigger,
            onToggle: () => setSideChatOpen((open) => !open),
          }}
          defaultModel="fixture"
          onOpenPlan={panel.openPlan}
          onDraftChange={(next) => {
            updateDraft(
              sessionId,
              typeof next === 'function' ? next(getDraft()) : next,
              snap.session.draft,
            );
            refresh((n) => n + 1);
          }}
          submitting={false}
          onSend={send}
          onStop={() => {}}
          onRetry={() => {}}
          onTrace={() => {}}
          onModelChange={() => {}}
          onEffortChange={() => {}}
          onModeChange={() => {}}
        />
        <WorkspaceRightPanel
          panelActions={layout}
          panel={panel}
          terminalActive={false}
          terminalPanel={null}
          browserPanel={null}
          sideChat={{ defaultModel: 'fixture' }}
        />
      </>
    );
  }

  const router = createRouter({
    routeTree: createRootRoute({ component: Fixture }),
    history: createMemoryHistory(),
  });

  createRoot(document.getElementById('app'), {
    onCaughtError(error) {
      console.error(error.stack);
    },
  }).render(
    <Provider store={store}>
      <QueryClientProvider client={query}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>
    </Provider>,
  );
`;

test('Composer fits a short narrow pane and grows with the draft', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const empty = snapshot('one', { ...draft, text: '' });

  await page.route('**/api/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/api/sessions/one') return reply(route, { ...empty, runs: [] });
    if (pathname === '/api/config') return reply(route, { config: run.config });
    if (pathname === '/api/advisors') return reply(route, { items: [], domains: [], issues: [] });
    return reply(route, {});
  });

  const css = ['composer.css', 'composer-toolbar.css'].map((name) =>
    readFileSync(path.join(FRONTEND_ROOT, 'src/features/chat/styles', name), 'utf8'),
  );
  const mounted = await mountComponentBundle(page, {
    bodyHtml: '<div id="app" style="width:320px"></div>',
    headHtml: `<style>
      * { box-sizing: border-box; }
      .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; }
      :root { --text-xs: 12px; --text-base: 14px; --ui-size-sm: 30px; }
      ${css.join('\n')}
    </style>`,
    entryCode: ENTRY_CODE,
  });

  try {
    const composer = page.locator('.chat-composer');
    const editor = composer.getByRole('textbox');
    const launcher = composer.getByRole('button', { name: '添加或调用命令', exact: true });
    const model = composer.getByRole('button', { name: '模型与推理深度', exact: true });
    const mode = composer.getByRole('combobox', { name: '运行模式', exact: true });
    const voice = composer.getByRole('button', { name: '语音输入', exact: true });
    await editor.waitFor();

    const more = composer.getByRole('button', { name: '更多输入操作', exact: true });
    await expect(more).toHaveAttribute('aria-expanded', 'true');

    const measurements: Array<{
      width: number;
      height: number;
      expanded: number;
      collapsed: number;
      editor: number;
    }> = [];
    const layouts = [
      { width: 320, height: 720, expandedMax: 104, collapsedMax: 68 },
      { width: 460, height: 768, expandedMax: 104, collapsedMax: 68 },
      { width: 460, height: 850, expandedMax: 104, collapsedMax: 68 },
      { width: 770, height: 851, expandedMax: 158, collapsedMax: 120 },
      { width: 770, height: 900, expandedMax: 158, collapsedMax: 120 },
      { width: 896, height: 1080, expandedMax: 162, collapsedMax: 123 },
    ];
    for (const { width, height, expandedMax, collapsedMax } of layouts) {
      await page.setViewportSize({ width: height === 1080 ? 1920 : 1280, height });
      await page.locator('#app').evaluate((node, value) => {
        node.style.width = `${value}px`;
      }, width);

      const expandedBox = await composer.boundingBox();
      const input = await editor.boundingBox();
      if (!expandedBox || !input) throw new Error('Composer has no layout');
      expect(expandedBox.height).toBeLessThanOrEqual(expandedMax);
      expect(input.width).toBeGreaterThan(85);

      for (const action of [launcher, mode, model, voice]) {
        const control = await action.boundingBox();
        if (!control) throw new Error('Composer control has no layout');
        if (height <= 850) {
          expect(
            Math.abs(control.y + control.height / 2 - (input.y + input.height / 2)),
          ).toBeLessThanOrEqual(3);
        } else {
          expect(control.y).toBeGreaterThanOrEqual(input.y + input.height);
        }
        expect(control.x).toBeGreaterThanOrEqual(expandedBox.x);
        expect(control.x + control.width).toBeLessThanOrEqual(expandedBox.x + expandedBox.width);
      }

      await more.click();
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      const collapsedBox = await composer.boundingBox();
      if (!collapsedBox) throw new Error('Collapsed composer has no layout');
      expect(collapsedBox.height).toBeLessThanOrEqual(collapsedMax);
      await more.click();
      await expect(more).toHaveAttribute('aria-expanded', 'true');

      measurements.push({
        width,
        height,
        expanded: expandedBox.height,
        collapsed: collapsedBox.height,
        editor: input.width,
      });
    }
    await test.info().attach('composer-layout.json', {
      body: JSON.stringify(measurements),
      contentType: 'application/json',
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.locator('#app').evaluate((node) => {
      node.style.width = '320px';
    });
    await mode.click();
    await expect(page.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await model.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(composer.getByRole('button', { name: '自动记忆', exact: true })).toBeVisible();
    const sideChat = composer.getByRole('button', { name: '侧边对话', exact: true });
    await sideChat.click();
    await expect(sideChat).toHaveAttribute('aria-pressed', 'true');
    await more.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await more.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'true');

    const initial = (await composer.boundingBox())?.height ?? 0;
    await editor.fill('line one');
    for (const line of ['line two', 'line three', 'line four']) {
      await editor.press('End');
      await editor.press('Shift+Enter');
      await page.keyboard.insertText(line);
    }
    expect((await composer.boundingBox())?.height).toBeGreaterThan(initial + 44);
    await editor.fill(Array.from({ length: 35 }, (_, index) => `Line ${index + 1}`).join('\n'));
    expect(await editor.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    await editor.fill('');
    expect((await composer.boundingBox())?.height).toBe(initial);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});

test('Plan stays server-authoritative through keyboard entry, failed send, feedback, and pinned history', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const consoleTypeErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('TypeError')) {
      consoleTypeErrors.push(message.text());
    }
  });

  let one = snapshot('one', draft);
  const two = snapshot('two', { ...draft, text: 'second session draft' });
  const mode = responseGate();
  const approval = responseGate();
  const late = responseGate();
  const requests: Array<{ path: string; body: unknown }> = [];
  let rejectDecision = true;
  let delaySecondPreview = false;

  await page.route('**/api/**', async (route) => {
    const reqPath = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (method === 'POST') requests.push({ path: reqPath, body: route.request().postDataJSON() });
    if (reqPath === '/api/bootstrap') return reply(route, { csrfToken: 'fixture' });
    if (reqPath === '/api/config') return reply(route, { config: run.config });
    if (reqPath === '/api/advisors') return reply(route, { items: [], domains: [], issues: [] });
    if (reqPath === '/api/sessions/one') return reply(route, one);
    if (reqPath === '/api/sessions/two') return reply(route, two);
    if (reqPath.endsWith('/plan/mode')) {
      await mode.promise;
      const planMode = { mode: 'on' as const, version };
      one = { ...one, session: { ...one.session, planMode } };
      return reply(route, { planMode });
    }
    if (reqPath.endsWith('/messages')) {
      return reply(route, { error: { code: 'PLAN_MODE_CHANGED', message: 'changed' } }, 409);
    }
    if (reqPath.endsWith(`/revisions/${legacy}`)) {
      return reply(route, {
        revision: legacy,
        title: 'Legacy proposal',
        createdAt: at,
        state: 'approved',
        text: '# Legacy proposal Markdown',
      });
    }
    if (reqPath.endsWith(`/revisions/${first}`)) {
      const summary = run.livePlan?.revisions[0];
      return reply(route, { ...summary, text: '# Immutable older Markdown' });
    }
    if (reqPath.endsWith(`/revisions/${second}`)) {
      const summary = run.livePlan?.revisions[1];
      if (!delaySecondPreview) {
        return reply(route, { ...summary, text: '# Current revision Markdown' });
      }
      await late.promise;
      await reply(route, { ...summary, text: 'Late first-session plan' }).catch(() => undefined);
      return;
    }
    if (reqPath.endsWith('/plan/run')) {
      if (rejectDecision) {
        rejectDecision = false;
        return reply(route, { error: { code: 'SESSION_COMMAND_BUSY', message: 'busy' } }, 409);
      }
      await approval.promise;
      return reply(route, { ok: true });
    }
    return reply(route, {});
  });

  const mounted = await mountComponentBundle(page, {
    bodyHtml: '<div id="app"></div>',
    entryCode: ENTRY_CODE,
  });

  try {
    const editor = page.locator('[contenteditable=true]').first();
    await editor.waitFor();
    await editor.fill('/file');
    const attachment = page.getByRole('option', { name: /上传附件.*\/file/u });
    await attachment.waitFor();
    const slashChooser = page.waitForEvent('filechooser');
    await editor.press('Enter');
    expect((await slashChooser).isMultiple()).toBe(true);

    await editor.fill(draft.text);
    const launcher = page.getByRole('button', { name: '添加或调用命令', exact: true });
    await launcher.click();
    expect(await launcher.getAttribute('aria-expanded')).toBe('true');
    expect(await editor.textContent()).toBe(draft.text);
    const toolbarChooser = page.waitForEvent('filechooser');
    await attachment.click();
    expect((await toolbarChooser).isMultiple()).toBe(true);
    expect(await launcher.getAttribute('aria-expanded')).toBe('false');
    expect(await editor.textContent()).toBe(draft.text);

    await editor.fill('/plan /');
    expect(await page.getByRole('listbox').count()).toBe(0);
    await launcher.press('Enter');
    await attachment.waitFor();
    expect(await editor.evaluate((root) => root === document.activeElement)).toBe(true);
    await editor.press('Escape');
    expect(await launcher.getAttribute('aria-expanded')).toBe('false');
    expect(await editor.textContent()).toBe('/plan /');

    await launcher.click();
    const planDraftChooser = page.waitForEvent('filechooser');
    await editor.press('Enter');
    expect((await planDraftChooser).isMultiple()).toBe(true);
    expect(await editor.textContent()).toBe(draft.text);

    await launcher.click();
    await page.getByRole('option', { name: /规划方案/ }).click();
    await editor.fill('plan syntax was edited');
    await editor.press('Enter');
    expect(requests.length).toBe(0);
    await editor.press('Escape');
    expect(await editor.textContent()).toBe(draft.text);

    const highlights = () =>
      editor.evaluate((root) =>
        Array.from(CSS.highlights.get('atelier-composer-command')?.values() ?? [], (range) =>
          range instanceof Range && root.contains(range.commonAncestorContainer)
            ? range.toString()
            : '',
        ).filter(Boolean),
      );
    await editor.fill('/pl');
    await page.getByRole('option', { name: /规划方案/ }).click();
    expect(await editor.textContent()).toBe('/plan ');
    expect(await highlights()).toEqual(['/plan']);
    await editor.press('Escape');
    expect(await editor.innerText()).toBe(draft.text);

    await editor.fill('/plan');
    expect(await editor.innerText()).toBe('/plan');
    expect(await highlights()).toEqual(['/plan']);
    const pendingMode = page.waitForRequest((request) => request.url().endsWith('/plan/mode'));
    await editor.press('Enter');
    await pendingMode;
    expect(await page.getByText('规划中', { exact: true }).count()).toBe(0);
    mode.resolve();
    await page.getByText('规划中', { exact: true }).waitFor();
    expect(await editor.innerText()).toBe(draft.text);
    expect(requests[0]?.body).toEqual({ mode: 'on', expectedVersion: null });

    await launcher.click();
    await attachment.waitFor();
    expect(await attachment.getAttribute('aria-disabled')).toBe('true');
    expect(await attachment.innerText()).toMatch(/退出规划模式后可上传附件/u);
    await editor.press('Escape');
    await editor.press('Enter');
    await page.getByRole('alert').filter({ hasText: '草稿已保留' }).waitFor();
    expect(await editor.innerText()).toBe(draft.text);
    expect(typeof requests[1]?.body).toBe('object');
    expect(JSON.stringify(requests[1]?.body)).toMatch(new RegExp(version));
    expect(JSON.stringify(requests[1]?.body)).toMatch(/recover this draft/);

    const historical: Run = {
      ...run,
      id: 'legacy',
      purpose: 'plan-proposal',
      status: 'completed',
      endedAt: at,
      livePlan: undefined,
      proposal: { revision: legacy, state: 'approved', text: '# Legacy proposal Markdown' },
    };
    one = {
      ...one,
      runs: [
        historical,
        {
          ...run,
          livePlan: {
            phase: 'planning',
            revisions: [
              { revision: first, title: 'Initial steps', state: 'review', createdAt: at },
            ],
          },
        },
      ],
      messages: [
        {
          id: 'old-user',
          sessionId: 'one',
          runId: historical.id,
          role: 'user',
          text: 'Legacy goal',
          createdAt: at,
        },
        {
          id: 'user',
          sessionId: 'one',
          runId: run.id,
          role: 'user',
          text: draft.text,
          createdAt: at,
        },
      ],
    };
    await editor.focus();
    await page.evaluate('window.fixture.refresh()');
    const preview = page.getByRole('region', { name: '方案预览', exact: true });
    await preview.getByRole('heading', { name: 'Immutable older Markdown' }).waitFor();
    expect(await editor.evaluate((node) => node === document.activeElement)).toBe(true);

    await launcher.click();
    await attachment.waitFor();
    expect(await attachment.getAttribute('aria-disabled')).toBe('true');
    expect(await attachment.innerText()).toMatch(/先完成或停止当前规划/u);
    await editor.press('Escape');
    await page.getByRole('button', { name: '关闭此方案预览' }).click();
    await page.evaluate('window.fixture.refresh()');
    expect(await preview.count()).toBe(0);

    one = { ...one, runs: [historical, run] };
    await page.evaluate('window.fixture.refresh()');
    await preview.getByRole('heading', { name: 'Current revision Markdown' }).waitFor();
    await page.getByText('待评审', { exact: true }).waitFor();

    const composer = page.locator('.chat-composer');
    const moreActions = composer.getByRole('button', { name: '更多输入操作', exact: true });
    await expect(moreActions).toHaveAttribute('aria-expanded', 'true');
    await expect(composer.getByRole('button', { name: '上下文详情', exact: true })).toBeVisible();
    await moreActions.click();
    await expect(moreActions).toHaveAttribute('aria-expanded', 'false');
    await moreActions.click();
    await expect(moreActions).toHaveAttribute('aria-expanded', 'true');

    await page.getByRole('textbox', { name: '反馈（可选）' }).fill('One risk to address');
    await page.getByRole('button', { name: '继续规划', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: '当前' }).last().waitFor();
    expect(requests[2]?.body).toEqual({
      action: 'revise',
      revision: second,
      feedback: 'One risk to address',
    });
    expect(await page.getByRole('textbox', { name: '反馈（可选）' }).inputValue()).toBe(
      'One risk to address',
    );

    await page.evaluate('window.fixture.locale("en")');
    const review = page.getByRole('region', { name: 'Safer steps', exact: true });
    const approve = review.getByRole('button', { name: 'Approve and continue', exact: true });
    await approve.click();
    await review.getByRole('button', { name: 'Approving…' }).waitFor();
    expect(await review.getByText('Approved', { exact: true }).count()).toBe(0);
    approval.resolve();
    await approve.waitFor();
    expect(await review.getByText('Approved', { exact: true }).count()).toBe(0);
    expect(requests[3]?.body).toEqual({ action: 'approve', revision: second });

    expect(run.livePlan).toBeTruthy();
    const implementation: Run = {
      ...run,
      livePlan: {
        phase: 'editing',
        revisions: (run.livePlan?.revisions ?? []).map((item) =>
          item.revision === second ? { ...item, state: 'approved' } : item,
        ),
      },
    };
    one = { ...one, runs: [historical, implementation] };
    await page.evaluate('window.fixture.refresh()');
    const approvedHistory = page.locator('[data-plan-history]').filter({ hasText: 'Safer steps' });
    await approvedHistory.getByText('Approved', { exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Current revision Markdown' }).waitFor();
    await review.waitFor({ state: 'detached' });
    expect(await page.getByRole('textbox', { name: 'Feedback (optional)' }).count()).toBe(0);
    const moreActionsEnglish = composer.getByRole('button', {
      name: 'More composer actions',
      exact: true,
    });
    await expect(moreActionsEnglish).toHaveAttribute('aria-expanded', 'true');
    await expect(
      composer.getByRole('button', { name: 'Context details', exact: true }),
    ).toBeVisible();
    await moreActionsEnglish.click();
    await expect(moreActionsEnglish).toHaveAttribute('aria-expanded', 'false');
    await moreActionsEnglish.click();
    await expect(moreActionsEnglish).toHaveAttribute('aria-expanded', 'true');

    const old = page.getByRole('button', { name: 'Preview revision 1: Initial steps' });
    await old.focus();
    await old.press('Enter');
    await page.getByRole('heading', { name: 'Immutable older Markdown' }).waitFor();
    expect(
      await page
        .getByRole('heading', { name: 'Plan preview' })
        .evaluate((node) => node === document.activeElement),
    ).toBe(true);
    await page.getByRole('button', { name: 'Expand plan preview' }).click();
    await page
      .getByRole('dialog', { name: 'Plan preview' })
      .getByRole('heading', { name: 'Immutable older Markdown' })
      .waitFor();
    await page.getByRole('button', { name: 'Dock plan preview' }).click();
    await page.getByRole('region', { name: 'Plan preview', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('heading', { name: 'Plan preview' }).waitFor({ state: 'detached' });
    await page.waitForFunction(
      () =>
        document.activeElement?.getAttribute('aria-label') === 'Preview revision 1: Initial steps',
    );

    await page.getByRole('button', { name: 'Preview legacy plan' }).click();
    await page.getByRole('heading', { name: 'Legacy proposal Markdown' }).waitFor();
    await page.getByRole('button', { name: 'Close this plan preview' }).click();

    delaySecondPreview = true;
    const pendingPreview = page.waitForRequest((request) =>
      request.url().endsWith(`/revisions/${second}`),
    );
    await page.getByRole('button', { name: 'Preview revision 2: Safer steps' }).click();
    await pendingPreview;
    await page.evaluate('window.fixture.select("two")');
    await page.getByText('second session draft', { exact: true }).waitFor();
    late.resolve();
    expect(await page.getByRole('heading', { name: 'Plan preview' }).count()).toBe(0);
    expect(await page.getByText('Late first-session plan', { exact: true }).count()).toBe(0);
    expect(await page.getByText('Plan mode', { exact: true }).count()).toBe(0);
    expect(consoleTypeErrors).toEqual([]);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
