/**
 * @file 在隔离浏览器验证引擎选择与跨会话委派。
 * @implementation 使用真实会话与新建草稿入口，回环 HTTP 替身覆盖本机引擎就地启用、登录与复查，验证 Codex 原生设置、持续模式、技能、局部用量与分支返回，验证 OpenCode 与 Pi 的纯文字会话，复用 IA13 样本并模拟协作、审批和流式更新。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { checkCodexCommands, checkChineseMode } from './codex-commands';
import { checkCodexPreferences, checkNextCodexSubmission, codexModels } from './codex-preferences';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { REPO_ROOT } from '#e2e/drivers/env.js';
import { interopEnginesSchema } from '@shared/sessions/interop/http';
import { readResolvedCss } from '@/test-utils/read-resolved-css';

const entryCode = `
 import React,{useState} from 'react';
 import {createRoot} from 'react-dom/client';
 import {Provider} from 'react-redux';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {createMemoryHistory,createRootRoute,createRouter,RouterProvider} from '@tanstack/react-router';
 import {TooltipProvider} from '@components/ui/tooltip';
 import {store} from '@/app/store';
 import {uiI18n} from '@/i18n';
 import SessionChat from '@/app/session/chat';
 import CodexSideConversation from '@/app/workspace/codex-side-conversation';
 import NewSessionChat from '@/app/session/new-chat';
 import {interopKeys} from '@/use-query/interop/keys';
 import {useSessionSnapshot} from '@/use-query/sessions/use-session-snapshot';
 import {sessionKeys} from '@/use-query/sessions/keys';
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 function Fixture(){
  const [id,select]=useState('');
  const {data}=useSessionSnapshot(id||undefined);
  const [error,setError]=useState('');
  const refresh=(sessionId=id)=>client.invalidateQueries({queryKey:sessionKeys.snapshot(sessionId)});
  const refreshEngines=()=>client.invalidateQueries({queryKey:interopKeys.scopes});
  window.fixture={select,refresh,refreshEngines,chinese:()=>uiI18n.changeLanguage('zh-CN'),english:()=>uiI18n.changeLanguage('en')};
  const common={defaultModel:'claude-sonnet-4-5',onError:setError,nativeExecution:true};
  const Chat=data?.session.engine==='codex'&&!data.session.draft.codexOrigin?.side?CodexSideConversation:SessionChat;
  return <>{error&&<output>{error}</output>}{!id?<NewSessionChat {...common} project={{id:'p',name:'fixture',available:true,path:'/fixture',branch:'',createdAt:''}} onSent={async(_,next)=>select(next)}/>:data&&<Chat key={id} {...common} snapshot={data} onSent={refresh} onOpenSession={select}/>}</>
 }
 const router=createRouter({routeTree:createRootRoute({component:Fixture}),history:createMemoryHistory()});
 createRoot(document.getElementById('app')).render(<Provider store={store}><QueryClientProvider client={client}><TooltipProvider><RouterProvider router={router}/></TooltipProvider></QueryClientProvider></Provider>);
`;

test('engine picker isolates source drafts and routes collaboration, permissions and stop to the active session', async ({
  page,
  mountBundle,
}) => {
  const sample = JSON.parse(
    readFileSync(join(REPO_ROOT, 'scripts/linux/interop/http.json'), 'utf8'),
  );
  const { engines } = interopEnginesSchema.parse(sample.inspect);
  let currentCodexModels = codexModels;
  for (const engine of ['opencode', 'pi'] as const) {
    engines.push({
      engine,
      available: true,
      models: [engine + '/model', engine + '/other'],
      nativePolicy: 'read_only',
      approvalModes: ['readonly'],
      tools: [],
      capabilities: { resume: true, steer: false, approvals: false, mcp: [] },
    });
  }
  let activeEngine = 'codex';
  const at = '2027-01-01T00:00:00Z';
  let id = '';
  let inspected = 0;
  let login = false;
  let enabled = false;
  let signedIn = false;
  const children = new Map<string, { text: string; side: boolean; pane: boolean }>();
  const codexActions: string[] = [];
  const sidePosts: Record<string, unknown>[] = [];
  let usages = 0;
  let failedFork = false;
  let pending = false;
  let localChecks = 0;
  const actions: unknown[] = [];
  let task = 'running';
  let text = '';
  let model = '';
  let mode = 'readonly';
  let preferences = {};
  let phase = 'idle';
  let delta = 'stream A';
  const posts: Record<string, unknown>[] = [];
  const session = () => ({
    id,
    projectId: 'p',
    engine: activeEngine,
    status: 'active',
    sdkSessionId: null,
    memoryDisabled: true,
    title: 'Codex',
    createdAt: at,
    updatedAt: at,
    draft: {
      text,
      mode,
      model,
      ...preferences,
      executionPreference: 'project-v1',
      contextPaths: [],
      attachmentIds: [],
    },
  });
  const run = () => ({
    id: 'run',
    sessionId: id,
    projectId: 'p',
    status: phase,
    prompt: 'request',
    mode: 'edit',
    executor: 'project-v1',
    memoryDisabled: true,
    startedAt: at,
    createdAt: at,
    endedAt: null,
    error: null,
    reason: null,
    retryOf: null,
    plan: [],
    contextPaths: [],
    attachmentIds: [],
    usage: null,
    config: {
      gateway: '',
      model: 'gpt-5.4',
      codexAccess: 'auto',
      codexEffort: 'high',
      maxTurns: 1,
      timeoutMs: 1000,
    },
  });
  const approval = () => ({
    sessionId: id,
    runId: 'run',
    id: 'approval',
    kind: 'mcp',
    path: null,
    command: 'read',
    before: null,
    after: null,
    diff: '',
    baseFingerprint: null,
    version: 'v1',
    status: 'pending',
    createdAt: at,
    expiresAt: '2099-01-01T00:00:00Z',
    reason: 'codex · native',
    toolCallId: 'tool',
  });
  const view = () => ({
    available: true,
    targets: [
      { sessionId: 'peer', engine: 'claude', busy: false },
      { sessionId: 'hidden', engine: 'codex', busy: false },
    ],
    tasks: [
      {
        taskId: 'a',
        targetSessionId: 'peer',
        engine: 'claude',
        status: task,
        deadline: at,
        summary: 'notes',
        replies: [{ messageId: 'm', summary: 'checked' }],
      },
    ],
  });
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const body = req.postDataJSON();
    const reply = (json: unknown, status = 200) => route.fulfill({ status, json });
    if (path === '/api/bootstrap') return reply({ csrfToken: 'token' });
    if (path === '/api/interop/codex') {
      if (req.method() === 'GET')
        return reply({ skills: [{ name: 'review', description: 'Review changes' }] });
      codexActions.push(body.action);
      if (body.action === 'usage') {
        usages++;
        if (usages === 1) return reply({}, 503);
        return reply(usages === 2 ? { usage: '5h · 67%', lifetimeTokens: 0 } : { activeDays: 12 });
      }
      if (body.action === 'promote-side') {
        const child = children.get(body.sessionId);
        if (!child) return reply({}, 404);
        child.pane = false;
        return reply({ sessionId: body.sessionId });
      }
      if (!failedFork) {
        failedFork = true;
        return reply({ error: { code: 'CODEX_SIDE_NO_HISTORY', message: 'No history' } }, 409);
      }
      if (body.side) {
        for (const [childId, child] of children) {
          if (!child.pane) continue;
          if (body.question && child.text) return reply({}, 409);
          if (body.question) child.text = body.question;
          return reply({ sessionId: childId });
        }
      }
      const child = 'child-' + children.size;
      children.set(child, { text: body.question ?? '', side: body.side, pane: body.side });
      return reply({ sessionId: child });
    }
    const key = path.slice('/api/sessions/'.length);
    const sideMessage = children.get(key.split('/')[0] ?? '');
    if (sideMessage && key.endsWith('/messages')) {
      sidePosts.push(body);
      if (body.text === 'keep after failed send') return reply({}, 503);
      sideMessage.text = '';
      return reply({
        queuedMessage: { id: 'side-q', createdAt: at, text: body.text, error: null },
      });
    }
    const child = children.get(key);
    if (child) {
      if (req.method() === 'PATCH') child.text = body.draft.text;
      const childSession = {
        ...session(),
        id: key,
        draft: {
          ...session().draft,
          text: child.text,
          codexOrigin: { sessionId: id, side: child.side, ...(child.pane && { pane: true }) },
          codexEffort: undefined,
          codexMode: undefined,
          codexAccess: 'read-only',
          mode: 'readonly',
        },
      };
      if (req.method() === 'PATCH') return reply({ session: childSession });
      expect(req.method()).toBe('GET');
      return reply({
        session: childSession,
        project: {
          id: 'p',
          name: 'fixture',
          path: '/fixture',
          available: true,
          createdAt: at,
          branch: '',
        },
        cursor: 0,
        events: [],
        attachments: [],
        artifacts: [],
        messages: [],
        runs: [],
        tools: [],
        permissions: [],
      });
    }
    if (path === '/api/interop/local') {
      localChecks++;
      if (req.method() === 'POST') {
        actions.push(body);
        if (body.action === 'enable') enabled = true;
        pending = body.action === 'login';
      }
      return reply({
        engines: [
          {
            engine: 'codex',
            source: 'automatic',
            installed: true,
            enabled,
            available: signedIn,
            loginPending: pending,
            canLogin: enabled && !pending && !signedIn,
            models: signedIn ? ['gpt-5.4'] : [],
          },
          {
            engine: 'acp',
            source: 'configured',
            installed: true,
            enabled: login,
            available: false,
            reason: login ? 'login_required' : 'disabled',
            models: [],
            loginPending: false,
            canLogin: false,
          },
        ],
      });
    }
    if (path === '/api/interop/engines') {
      inspected++;
      const requested = url.searchParams.get('sessionId');
      return reply({
        engines: engines.map((item) =>
          item.engine === 'codex'
            ? {
                ...item,
                available: signedIn,
                nativePolicy: 'codex',
                codexModels: currentCodexModels,
                reason: signedIn ? undefined : enabled ? 'login_required' : 'disabled',
                models: signedIn ? ['gpt-5.4', 'gpt-alt'] : [],
              }
            : item.engine === 'acp' && login
              ? { ...item, reason: 'login_required' }
              : item,
        ),
        ...(requested && (requested === id || children.has(requested))
          ? { target: { ...sample.inspect.target, engine: activeEngine, sessionId: requested } }
          : {}),
      });
    }
    if (path === '/api/interop/sessions') {
      posts.push(body);
      id = body.draftId;
      activeEngine = body.engine;
      model = body.model;
      return reply(
        { target: { ...sample.created.target, engine: activeEngine, sessionId: id } },
        201,
      );
    }
    if (path === '/api/interop/collaboration') return reply(view());
    if (path === '/api/interop/collaboration/cancel') {
      posts.push(body);
      task = 'cancelled';
      return reply(view());
    }
    if (path === '/api/sessions/' + id + '/messages') {
      posts.push(body);
      return reply({ queuedMessage: { id: 'q', createdAt: at, text: 'request', error: null } });
    }
    if (path === '/api/permissions/approval') return reply({ permission: approval() });
    if (path === '/api/permissions/approval/diff') return reply(approval());
    if (path === '/api/permissions/approval/decision') {
      posts.push(body);
      phase = 'running';
      return reply({ permission: { ...approval(), status: 'denied' } });
    }
    if (path === '/api/runs/run/stop') {
      phase = 'stopping';
      return reply({ run: run() });
    }
    if (path === '/api/sessions/' + id) {
      if (req.method() === 'PATCH') {
        text = body.draft.text;
        model = body.draft.model;
        mode = body.draft.mode;
        preferences = {
          codexMode: body.draft.codexMode,
          codexAccess: body.draft.codexAccess,
          codexEffort: body.draft.codexEffort,
        };
        return reply({ session: session() });
      }
      const pending = phase === 'awaiting_permission';
      const owned = { sessionId: id, runId: 'run' };
      return reply({
        session: session(),
        project: {
          id: 'p',
          name: 'fixture',
          path: '/fixture',
          available: true,
          createdAt: at,
          branch: '',
        },
        cursor: 0,
        events: [],
        attachments: [],
        artifacts: [],
        messages:
          phase === 'idle'
            ? []
            : [
                { ...owned, id: 'user', createdAt: at, role: 'user', text: 'request' },
                { ...owned, id: 'assistant', createdAt: at, role: 'assistant', text: delta },
              ],
        runs: phase === 'idle' ? [] : [run()],
        tools: pending
          ? [
              {
                ...owned,
                id: 'tool',
                name: 'native_approval',
                inputSummary: 'review',
                output: '',
                status: phase,
                startedAt: at,
                endedAt: null,
                permissionId: 'approval',
              },
            ]
          : [],
        permissions: pending ? [approval()] : [],
      });
    }
    if (path === '/api/advisors') return reply({ items: [], domains: [], issues: [] });
    return reply({});
  });
  // 组件夹具不经过 Tailwind，补齐 Radix Portal 定位所需的工具类。
  const css = process.env.ATELIER_SELECTOR_CSS
    ? readFileSync(process.env.ATELIER_SELECTOR_CSS, 'utf8')
    : ['styles.css', 'features/chat/chat.css', 'app/workspace/codex-side-conversation.css']
        .map((file) => readResolvedCss(join(REPO_ROOT, 'frontend/src', file)))
        .concat(
          '.fixed{position:fixed}.inset-0{inset:0}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden}',
        )
        .join('\n');
  await page.setViewportSize({ width: 1280, height: 800 });
  await mountBundle({
    entryCode,
    headHtml: '<style>' + css + '</style>',
    bodyHtml: '<div id="app" class="flex h-screen flex-col"></div>',
  });
  const screenshot = async (name: string) => {
    const folder = process.env.ATELIER_SELECTOR_EVIDENCE;
    if (folder) await page.screenshot({ path: join(folder, name + '.png') });
  };
  await page.evaluate("document.documentElement.dataset.theme='classic'");
  const editor = page.locator('.chat-composer').getByRole('textbox');
  await editor.fill('unsent draft');
  const trigger = page.getByRole('button', {
    name: /会话引擎与协作|Session engine and collaboration/,
  });
  expect(inspected).toBe(0);
  expect(localChecks).toBe(0);
  for (const [name, engine] of [
    ['OpenCode', 'opencode'],
    ['Pi', 'pi'],
  ] as const) {
    await trigger.press('Enter');
    await page.getByRole('radio', { name, exact: true }).click();
    await expect(page.getByText(/仅支持只读文字对话/)).toBeVisible();
    await expect(page.getByRole('combobox', { name: '模型', exact: true })).toHaveText(
      engine + '/model',
    );
    await page.getByRole('combobox', { name: '模型', exact: true }).click();
    await page.getByRole('option', { name: engine + '/other' }).click();
    await page.getByRole('button', { name: '创建并打开' }).click();
    await expect(trigger).toContainText(name);
    expect(posts.shift()).toEqual({
      engine,
      projectId: 'p',
      model: engine + '/other',
      draftId: id,
    });
    await trigger.click();
    await expect(page.getByRole('tab', { name: '协作' })).toHaveCount(0);
    await expect(page.getByRole('radio', { name: '只读' })).toBeChecked();
    await expect(page.getByRole('radio', { name: '逐次审批' })).toHaveCount(0);
    await expect(page.getByText(/仅支持只读文字对话/)).toBeVisible();
    await expect(
      page.getByText(engine === 'opencode' ? /通过 ACP 续聊/ : /通过 RPC 恢复/),
    ).toBeVisible();
    await screenshot('session-' + engine);
    await page.evaluate(
      "document.documentElement.dataset.theme='midnight';window.fixture.english()",
    );
    await expect(
      page.getByText(engine === 'pi' ? /Read-only Pi chat/ : /Read-only OpenCode chat/),
    ).toBeVisible();
    await screenshot('midnight-' + engine);
    await page.evaluate(
      "document.documentElement.dataset.theme='classic';window.fixture.chinese()",
    );
    await expect(page.getByText(/仅支持只读文字对话/)).toBeVisible();
    await page.keyboard.press('Escape');
    await editor.fill('/help');
    await expect(page.getByText(/只读会话不执行命令/)).toBeVisible();
    await editor.fill('@file');
    await expect(page.getByText(/只读会话无法读取/)).toHaveCount(engine === 'opencode' ? 1 : 0);
    await editor.fill('');
    await expect(page.getByText(/只读会话无法读取|只读会话不执行命令/)).toHaveCount(0);
    await page.evaluate("window.fixture.select('')");
    await expect(editor).toHaveText('unsent draft');
  }
  await trigger.press('Enter');
  await page.getByRole('radio', { name: 'Codex' }).click();
  await page.getByRole('radio', { name: 'Codex' }).press('ArrowRight');
  await expect(page.getByText('未启用此引擎。')).toBeVisible();
  login = true;
  await page.getByRole('button', { name: '重新检测' }).click();
  await expect(page.getByText(/尚未登录/)).toBeVisible();
  await screenshot('01-unavailable');
  await page.getByRole('radio', { name: 'Codex' }).click();
  const repairDraft = page.getByRole('dialog').getByRole('textbox');
  await repairDraft.fill('keep throughout repair');
  await page.getByRole('button', { name: '启用', exact: true }).click();
  await page.getByRole('button', { name: '在浏览器中登录' }).click();
  await expect(page.getByText(/请在系统浏览器完成登录/)).toBeVisible();
  await screenshot('01-login');
  await page.getByRole('button', { name: '取消登录' }).click();
  await page.getByRole('button', { name: '在浏览器中登录' }).click();
  await expect(page.getByRole('button', { name: '取消登录' })).toBeEnabled();
  signedIn = true;
  pending = false;
  await page.getByRole('button', { name: '重新检测' }).click();
  await expect(repairDraft).toHaveValue('keep throughout repair');
  expect(actions).toEqual(
    ['enable', 'login', 'cancelLogin', 'login'].map((action) => ({ engine: 'codex', action })),
  );
  await page.getByRole('combobox', { name: '模型', exact: true }).click();
  await page.getByRole('option', { name: 'gpt-alt' }).click();
  await page.getByRole('button', { name: '复制当前草稿文字' }).click();
  const summary = page.getByRole('dialog').getByRole('textbox');
  await expect(summary).toHaveValue('unsent draft');
  await summary.fill('reviewed');
  await screenshot('02-new');
  await page.getByRole('button', { name: '创建并打开' }).click();
  await expect(editor).toHaveText('reviewed');
  expect(posts[0]).toEqual({ engine: 'codex', projectId: 'p', model: 'gpt-alt', draftId: id });
  await page.evaluate("window.fixture.select('')");
  await expect(editor).toHaveText('unsent draft');
  await page.evaluate('window.fixture.select(' + JSON.stringify(id) + ')');
  await expect(editor).toHaveText('reviewed');
  await expect(page.locator('.composer-command-launcher')).toHaveCount(0);
  await checkChineseMode(page, editor, screenshot);
  await trigger.press('Enter');
  await page.getByText('可请求的工具').click();
  await expect(page.getByText('terminal_input')).toHaveCount(0);
  await checkCodexPreferences(page, screenshot);
  await expect(page.getByText('terminal_input')).toBeVisible();
  currentCodexModels = codexModels.map((item) =>
    item.model === 'gpt-alt' ? { ...item, efforts: [] } : item,
  );
  await page.evaluate('window.fixture.refreshEngines()');
  const effort = page.getByRole('combobox', { name: '推理强度' });
  await expect(effort).toContainText('极低');
  await effort.click();
  await expect(page.getByRole('option', { name: '极低' })).toHaveCount(0);
  await page.getByRole('option', { name: '模型默认' }).click();
  await expect(effort).toBeDisabled();
  currentCodexModels = codexModels;
  await page.evaluate('window.fixture.refreshEngines()');
  await page.getByRole('combobox', { name: '模型', exact: true }).click();
  await page.getByRole('option', { name: 'gpt-5.4' }).click();
  await expect(page.getByRole('combobox', { name: '推理强度' })).toContainText('模型默认');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate("document.documentElement.dataset.theme='midnight';window.fixture.english()");
  await trigger.press('Enter');
  await page.getByRole('tab', { name: 'Current session' }).press('End');
  await page.getByRole('combobox', { name: 'Target session' }).click();
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.getByRole('option', { name: /peer/ }).click();
  await page.getByLabel('Task summary').fill('verify input');
  await screenshot('03-collaboration');
  await page.getByRole('button', { name: 'Send delegation request' }).click();
  await expect(page.getByText(/Request sent/)).toBeVisible();
  expect(posts[1]).toMatchObject({
    text: expect.stringContaining('"targetSessionId":"peer"'),
    model: 'gpt-5.4',
    codexAccess: 'auto',
    mode: 'edit',
    executionPreference: 'project-v1',
    attachmentIds: [],
    contextPaths: [],
  });
  expect(String(posts[1]?.text)).not.toContain('reviewed');
  await page.getByRole('button', { name: 'Cancel task' }).click();
  await expect(page.getByText('Cancelled')).toBeVisible();
  expect(posts[2]).toEqual({ projectId: 'p', sessionId: id, taskId: 'a' });
  await page.keyboard.press('Escape');
  await expect(editor).toHaveText('reviewed');
  phase = 'running';
  await page.evaluate('window.fixture.refresh()');
  await expect(page.getByText('stream A')).toBeVisible();
  delta = 'stream AB';
  phase = 'awaiting_permission';
  await page.evaluate('window.fixture.refresh()');
  await expect(page.getByText('stream AB')).toBeVisible();
  await trigger.press('Enter');
  await expect(page.getByText(/Approval pending · Native engine request/)).toBeVisible();
  await checkNextCodexSubmission(page, screenshot);
  await screenshot('04-approval');
  await page.keyboard.press('Escape');
  await expect(page.locator('#input-help')).not.toContainText('MCP');
  await page.getByRole('button', { name: 'Review and approve' }).click();
  await expect(page.getByRole('dialog').getByText('Codex native request')).toBeVisible();
  await screenshot('05-deny');
  await page.getByRole('button', { name: 'Deny', exact: true }).click();
  await expect.poll(() => posts[3]).toEqual({ decision: 'deny', version: 'v1' });
  await page.keyboard.press('Escape');
  await page.locator('.composer-stop-button').click();
  await expect.poll(() => phase).toBe('stopping');
  await expect(editor).toHaveText('reviewed');
  phase = 'idle';
  await page.evaluate('window.fixture.refresh()');
  await checkCodexCommands(page, screenshot, posts, codexActions, sidePosts);
});
