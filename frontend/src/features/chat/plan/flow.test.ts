/**
 * @file 验证桌面规划的编辑器、快照、评审及修订预览。
 * @implementation 在 Chromium 中运行真实 React、Lexical、查询与工作区面板，以延迟 HTTP 夹具验证命令入口、草稿隔离、附件限制及服务端规划和评审状态。
 * @updated 2026-11-30T11:01:20+08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, type Route } from 'playwright-core';
import type { Snapshot } from '@/api/types';
import type { Draft, Run } from '@shared/types';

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

const browserPath = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/opt/google/chrome/chrome',
].find(existsSync);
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

test(
  'Plan stays server-authoritative through keyboard entry, failed send, feedback, and pinned history',
  { skip: !browserPath, timeout: 60_000 },
  async () => {
    const root = fileURLToPath(new URL('../../../..', import.meta.url));
    const compiled = await build({
      absWorkingDir: root,
      tsconfig: `${root}/tsconfig.json`,
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      loader: { '.css': 'empty' },
      alias: {
        '@atelier/markdown': `${root}/../packages/markdown/src/index.tsx`,
        '@atelier/markdown/style.css': `${root}/../packages/markdown/src/style.css`,
      },
      stdin: {
        resolveDir: root,
        loader: 'tsx',
        contents: `
        import React, {useState} from 'react'; import {createRoot} from 'react-dom/client';
        import {Provider} from 'react-redux';
        import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
        import {createMemoryHistory, createRootRoute, createRouter, RouterProvider} from '@tanstack/react-router';
        import Chat from '@features/chat';
        import {store} from '@/app/store';
        import {readDraft, updateDraft, submitDraft} from '@/app/drafts';
        import {useWorkspacePanel} from '@/app/panels/use-workspace-panel';
        import {WorkspaceRightPanel} from '@/app/panels/workspace-right-panel';
        import {api} from '@/api/client';
        import {commandError} from '@features/chat/commands/errors';
        import {useUiTranslation} from '@/i18n';
        import {useSessionSnapshot} from '@/use-query/sessions/use-session-snapshot';
        import {sessionKeys} from '@/use-query/sessions/keys';
        import {uiI18n} from '@/i18n';
        const query = new QueryClient({defaultOptions:{queries:{retry:false}}});
        function Fixture() {
          const [sessionId, select] = useState('one');
          const [notice, setNotice] = useState('');
          const [, refresh] = useState(0);
          const {t} = useUiTranslation('chat');
          const {data: snapshot} = useSessionSnapshot(sessionId);
          const panel = useWorkspacePanel({sessionId, snapshot, width:1280, autoPreviewPlans:true});
          window.fixture = {select, refresh:() => query.invalidateQueries({queryKey:sessionKeys.snapshot(sessionId)}), locale:(locale) => uiI18n.changeLanguage(locale)};
          if (!snapshot) return null;
          const getDraft = () => readDraft(sessionId, snapshot.session.draft);
          const send = () => submitDraft(sessionId, snapshot.session.draft,
            ({body}) => api('/api/sessions/'+sessionId+'/messages', {method:'POST', body}), false, 'fixture', false, undefined,
            {expectedVersion:snapshot.session.planMode?.version ?? null, planning:(snapshot.session.planMode?.pending ?? snapshot.session.planMode?.mode) === 'on'})
            .catch(error => setNotice(commandError(error, 'unexpected error', t)));
          const layout = {expanded:panel.fullWindow, expandable:true, onRequestHide:() => panel.collapseRight(), onRequestExpand:panel.toggleExpanded};
          return <>{notice ? <p role="alert">{notice}</p> : null}<Chat snapshot={snapshot} draft={getDraft()} getDraft={getDraft} desktopCommands defaultModel="fixture"
            onOpenPlan={panel.openPlan} onDraftChange={next => {updateDraft(sessionId, typeof next === 'function' ? next(getDraft()) : next, snapshot.session.draft); refresh(n=>n+1);}}
            submitting={false} onSend={send} onStop={()=>{}} onRetry={()=>{}} onTrace={()=>{}} onModelChange={()=>{}} onEffortChange={()=>{}} onModeChange={()=>{}} />
            <WorkspaceRightPanel panelActions={layout} panel={panel} terminalActive={false} terminalPanel={null} browserPanel={null} sideChat={{defaultModel:'fixture'}} />
          </>;
        }
        const router = createRouter({routeTree:createRootRoute({component:Fixture}), history:createMemoryHistory()});
        createRoot(document.getElementById('app'), {onCaughtError(error) {console.error(error.stack);}}).render(<Provider store={store}><QueryClientProvider client={query}><RouterProvider router={router}/></QueryClientProvider></Provider>);
      `,
      },
    });
    const bundle = compiled.outputFiles[0]?.text;
    assert.ok(bundle);
    const server = createServer((request, response) => {
      if (request.url === '/bundle.js') {
        response.setHeader('Content-Type', 'text/javascript');
        response.end(bundle);
      } else
        response.end(
          '<!doctype html><div id="app"></div><script type="module" src="/bundle.js"></script>',
        );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const browser = await chromium.launch({
      executablePath: browserPath,
      headless: true,
      args: ['--no-sandbox'],
    });
    const errors: string[] = [];
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.setDefaultTimeout(7_000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error' && message.text().includes('TypeError'))
          errors.push(message.text());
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
        const path = new URL(route.request().url()).pathname;
        const method = route.request().method();
        if (method === 'POST') requests.push({ path, body: route.request().postDataJSON() });
        if (path === '/api/bootstrap') return reply(route, { csrfToken: 'fixture' });
        if (path === '/api/config') return reply(route, { config: run.config });
        if (path === '/api/advisors') return reply(route, { items: [], domains: [], issues: [] });
        if (path === '/api/sessions/one') return reply(route, one);
        if (path === '/api/sessions/two') return reply(route, two);
        if (path.endsWith('/plan/mode')) {
          await mode.promise;
          const planMode = { mode: 'on' as const, version };
          one = { ...one, session: { ...one.session, planMode } };
          return reply(route, { planMode });
        }
        if (path.endsWith('/messages'))
          return reply(route, { error: { code: 'PLAN_MODE_CHANGED', message: 'changed' } }, 409);
        if (path.endsWith(`/revisions/${legacy}`))
          return reply(route, {
            revision: legacy,
            title: 'Legacy proposal',
            createdAt: at,
            state: 'approved',
            text: '# Legacy proposal Markdown',
          });
        if (path.endsWith(`/revisions/${first}`)) {
          const summary = run.livePlan?.revisions[0];
          return reply(route, { ...summary, text: '# Immutable older Markdown' });
        }
        if (path.endsWith(`/revisions/${second}`)) {
          const summary = run.livePlan?.revisions[1];
          if (!delaySecondPreview)
            return reply(route, { ...summary, text: '# Current revision Markdown' });
          await late.promise;
          await reply(route, { ...summary, text: 'Late first-session plan' }).catch(
            () => undefined,
          );
          return;
        }
        if (path.endsWith('/plan/run')) {
          if (rejectDecision) {
            rejectDecision = false;
            return reply(route, { error: { code: 'SESSION_COMMAND_BUSY', message: 'busy' } }, 409);
          }
          await approval.promise;
          return reply(route, { ok: true });
        }
        return reply(route, {});
      });
      await page.goto(`http://127.0.0.1:${address.port}`);
      const editor = page.locator('[contenteditable=true]').first();
      await editor.waitFor().catch(async (error: unknown) => {
        assert.fail(
          `${String(error)}\n${errors.join('\n')}\n${await page.locator('body').innerText()}`,
        );
      });
      await editor.fill('/file');
      const attachment = page.getByRole('option', { name: /上传附件.*\/file/u });
      await attachment.waitFor();
      const slashChooser = page.waitForEvent('filechooser');
      await editor.press('Enter');
      assert.equal((await slashChooser).isMultiple(), true);
      await editor.fill(draft.text);
      const launcher = page.getByRole('button', { name: '添加或调用命令', exact: true });
      await launcher.click();
      assert.equal(await launcher.getAttribute('aria-expanded'), 'true');
      assert.equal(await editor.textContent(), draft.text);
      const toolbarChooser = page.waitForEvent('filechooser');
      await attachment.click();
      assert.equal((await toolbarChooser).isMultiple(), true);
      assert.equal(await launcher.getAttribute('aria-expanded'), 'false');
      assert.equal(await editor.textContent(), draft.text);
      await editor.fill('/plan /');
      assert.equal(await page.getByRole('listbox').count(), 0);
      await launcher.press('Enter');
      await attachment.waitFor();
      assert.equal(await editor.evaluate((root) => root === document.activeElement), true);
      await editor.press('Escape');
      assert.equal(await launcher.getAttribute('aria-expanded'), 'false');
      assert.equal(await editor.textContent(), '/plan /');
      await launcher.click();
      const planDraftChooser = page.waitForEvent('filechooser');
      await editor.press('Enter');
      assert.equal((await planDraftChooser).isMultiple(), true);
      assert.equal(await editor.textContent(), draft.text);
      await launcher.click();
      await page.getByRole('option', { name: /规划方案/ }).click();
      await editor.fill('plan syntax was edited');
      await editor.press('Enter');
      assert.equal(requests.length, 0);
      await editor.press('Escape');
      assert.equal(await editor.textContent(), draft.text);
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
      assert.equal(await editor.textContent(), '/plan ');
      assert.deepEqual(await highlights(), ['/plan']);
      await editor.press('Escape');
      assert.equal(await editor.innerText(), draft.text);
      await editor.fill('/plan');
      assert.equal(await editor.innerText(), '/plan');
      assert.deepEqual(await highlights(), ['/plan']);
      const pendingMode = page.waitForRequest((request) => request.url().endsWith('/plan/mode'));
      await editor.press('Enter');
      await pendingMode;
      assert.equal(await page.getByText('规划中', { exact: true }).count(), 0);
      mode.resolve();
      await page.getByText('规划中', { exact: true }).waitFor();
      assert.equal(await editor.innerText(), draft.text);
      assert.deepEqual(requests[0]?.body, { mode: 'on', expectedVersion: null });
      await launcher.click();
      await attachment.waitFor();
      assert.equal(await attachment.getAttribute('aria-disabled'), 'true');
      assert.match(await attachment.innerText(), /退出规划模式后可上传附件/u);
      await editor.press('Escape');
      await editor.press('Enter');
      await page.getByRole('alert').filter({ hasText: '草稿已保留' }).waitFor();
      assert.equal(await editor.innerText(), draft.text);
      assert.equal(typeof requests[1]?.body, 'object');
      assert.match(JSON.stringify(requests[1]?.body), new RegExp(version));
      assert.match(JSON.stringify(requests[1]?.body), /recover this draft/);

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
      assert.equal(await editor.evaluate((node) => node === document.activeElement), true);
      await launcher.click();
      await attachment.waitFor();
      assert.equal(await attachment.getAttribute('aria-disabled'), 'true');
      assert.match(await attachment.innerText(), /先完成或停止当前规划/u);
      await editor.press('Escape');
      await page.getByRole('button', { name: '关闭此方案预览' }).click();
      await page.evaluate('window.fixture.refresh()');
      assert.equal(await preview.count(), 0);
      one = { ...one, runs: [historical, run] };
      await page.evaluate('window.fixture.refresh()');
      await preview.getByRole('heading', { name: 'Current revision Markdown' }).waitFor();
      await page.getByText('待评审', { exact: true }).waitFor();
      const statusDock = page.locator('.chat-composer .composer-status-dock');
      await statusDock.getByRole('button', { name: '上下文详情', exact: true }).waitFor();
      assert.equal(
        await page.locator('.chat-composer').evaluate((node) => {
          const box = node.querySelector('.composer-box');
          const context = node.querySelector('.composer-status-dock .context-usage-trigger');
          return Boolean(
            box &&
            context &&
            box.compareDocumentPosition(context) & Node.DOCUMENT_POSITION_FOLLOWING,
          );
        }),
        true,
      );
      await page.getByRole('textbox', { name: '反馈（可选）' }).fill('One risk to address');
      await page.getByRole('button', { name: '继续规划', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: '当前' }).last().waitFor();
      assert.deepEqual(requests[2]?.body, {
        action: 'revise',
        revision: second,
        feedback: 'One risk to address',
      });
      assert.equal(
        await page.getByRole('textbox', { name: '反馈（可选）' }).inputValue(),
        'One risk to address',
      );
      await page.evaluate('window.fixture.locale("en")');
      const review = page.getByRole('region', { name: 'Safer steps', exact: true });
      const approve = review.getByRole('button', { name: 'Approve and continue', exact: true });
      await approve.click();
      await review.getByRole('button', { name: 'Approving…' }).waitFor();
      assert.equal(await review.getByText('Approved', { exact: true }).count(), 0);
      approval.resolve();
      await approve.waitFor();
      assert.equal(await review.getByText('Approved', { exact: true }).count(), 0);
      assert.deepEqual(requests[3]?.body, { action: 'approve', revision: second });

      assert.ok(run.livePlan);
      const implementation: Run = {
        ...run,
        livePlan: {
          phase: 'editing',
          revisions: run.livePlan.revisions.map((item) =>
            item.revision === second ? { ...item, state: 'approved' } : item,
          ),
        },
      };
      one = { ...one, runs: [historical, implementation] };
      await page.evaluate('window.fixture.refresh()');
      const approvedHistory = page
        .locator('[data-plan-history]')
        .filter({ hasText: 'Safer steps' });
      await approvedHistory.getByText('Approved', { exact: true }).waitFor();
      await page.getByRole('heading', { name: 'Current revision Markdown' }).waitFor();
      await review.waitFor({ state: 'detached' });
      assert.equal(await page.getByRole('textbox', { name: 'Feedback (optional)' }).count(), 0);
      assert.equal(
        await statusDock.getByRole('button', { name: 'Context details', exact: true }).count(),
        1,
      );

      const old = page.getByRole('button', { name: 'Preview revision 1: Initial steps' });
      await old.focus();
      await old.press('Enter');
      await page.getByRole('heading', { name: 'Immutable older Markdown' }).waitFor();
      assert.equal(
        await page
          .getByRole('heading', { name: 'Plan preview' })
          .evaluate((node) => node === document.activeElement),
        true,
      );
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
          document.activeElement?.getAttribute('aria-label') ===
          'Preview revision 1: Initial steps',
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
      assert.equal(await page.getByRole('heading', { name: 'Plan preview' }).count(), 0);
      assert.equal(await page.getByText('Late first-session plan', { exact: true }).count(), 0);
      assert.equal(await page.getByText('Plan mode', { exact: true }).count(), 0);
      assert.deepEqual(errors, []);
    } catch (error) {
      if (errors.length > 0 && error instanceof Error) {
        error.message = `${error.message}\nCaptured page/console errors:\n${errors.join('\n')}`;
      }
      throw error;
    } finally {
      await browser.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
