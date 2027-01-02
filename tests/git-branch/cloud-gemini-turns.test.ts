/**
 * @file 用隔离的浏览器替身覆盖 Gemini 提交、轮次去重、接管恢复与原会话追问。
 * @implementation 固定结构化观测和可控应答，覆盖首轮预热和恢复围栏、提交核对及原线程追问。覆盖关闭提及菜单时传递的完整草稿。覆盖退避、取消和草稿变化。
 * @updated 2027-01-02T14:50:23+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { desktopBrowserArgs } from '#shared/desktop/browser.js';
import type { CloudTurn } from '#shared/desktop/cloud-sessions.js';
import type { GeminiObservation } from '#shared/desktop/gemini-observation.js';
import {
  createGeminiTurns,
  geminiFailureReason,
  geminiWebProvider,
  launchCloudSession,
  openGeminiPage,
  type CloudSessionBrowserDriver,
  type CloudSessionDriverCall,
} from '#server/modules/cloud-sessions/index.js';

const home = 'https://gemini.google.com/u/2/app';
const thread = `${home}/abcdef`;
const projectId = 'gemini-test';

function fixture(
  overrideObservation?: (
    observed: GeminiObservation,
    page: { opens: number; snapshots: number },
  ) => Partial<GeminiObservation> | void,
) {
  const state = {
    tabId: randomUUID(),
    url: home,
    mode: 'task' as GeminiObservation['mode'],
    closed: false,
    clicks: 0,
    opens: 0,
    snapshots: 0,
    controlled: false,
    generating: false,
    lostClick: false,
    hydrate: 0,
    hideSubmitted: false,
    draft: '',
    lastUserText: '',
    userCount: 0,
    replyCount: 0,
    lastReplyText: '',
    historyOverride: undefined as
      | Partial<
          Pick<GeminiObservation, 'userCount' | 'replyCount' | 'lastUserText' | 'lastReplyText'>
        >
      | undefined,
  };
  const calls: CloudSessionDriverCall[] = [];
  const driver: CloudSessionBrowserDriver = {
    async invoke(call) {
      calls.push(call);
      assert.equal(state.controlled, false, 'takeover permits no automation');
      if (call.name === 'browser_open_tab') {
        state.opens += 1;
        if (state.opens > 1) state.tabId = randomUUID();
        state.closed = false;
        state.url = String(call.args.url);
        return { text: `tabId: ${state.tabId}\n已打开 ${state.url}` };
      }
      if (state.closed || call.tabId !== state.tabId) throw new Error('该标签不属于当前项目。');
      if (call.name === 'browser_snapshot') {
        state.snapshots += 1;
        assert.equal(call.args.geminiTask, true);
        const hydrated = state.hydrate-- <= 0;
        const exposeHistory = hydrated && !state.hideSubmitted;
        const observed: GeminiObservation = {
          url: state.url,
          mode: state.mode,
          blocked: 'none',
          generating: state.generating,
          inputReady: true,
          inputText: state.draft,
          inputRef: 'r1-1',
          sendRef: state.draft ? 'r1-2' : undefined,
          userCount: exposeHistory ? state.userCount : 0,
          replyCount: exposeHistory ? state.replyCount : 0,
          lastUserText: exposeHistory ? state.lastUserText : '',
          lastReplyText: exposeHistory ? state.lastReplyText : '',
          ...state.historyOverride,
        };
        return { text: JSON.stringify({ ...observed, ...overrideObservation?.(observed, state) }) };
      }
      if (call.name === 'browser_type') {
        assert.equal(state.mode, 'task');
        assert.equal(call.args.clear, false);
        assert.equal(call.args.submit, false);
        state.draft = String(call.args.text);
        return {};
      }
      if (call.name === 'browser_click') {
        if (call.args.target === 'r1-3') {
          state.mode = 'task';
          return {};
        }
        assert.equal(call.args.target, 'r1-2');
        state.clicks += 1;
        state.lastUserText = state.draft;
        state.draft = '';
        state.lastReplyText = '';
        state.userCount += 1;
        state.url = thread;
        state.generating = true;
        if (state.lostClick) throw new Error('IPC disconnected after click');
        return {};
      }
      throw new Error(`Unexpected call ${call.name}`);
    },
  };
  return {
    state,
    driver,
    calls,
    complete(text: string) {
      state.replyCount += 1;
      state.lastReplyText = text;
      state.generating = false;
    },
  };
}

async function waitFor(
  turn: CloudTurn,
  expected: CloudTurn['status'],
  timeoutMs = 4_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (turn.status !== expected && Date.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(turn.status, expected, turn.message);
}

function startStartupTest(page: ReturnType<typeof fixture>, signal?: AbortSignal) {
  const turns = createGeminiTurns({
    createDriver: () => page.driver,
    fastPollMs: 5,
    preparePollMs: 1,
  });
  const turn = turns.start(
    { projectId, requestId: 'startup', branchName: 'test', promptText: '启动', entryUrl: home },
    signal ? { signal, driver: page.driver } : undefined,
  );
  return { turn, turns };
}

test('warms the existing new tab until the task mode and input are ready before typing', async () => {
  const page = fixture((observed, { snapshots }) => {
    if (snapshots === 1) return { mode: 'unknown', inputRef: undefined };
    if (observed.mode === 'chat') return { taskRef: 'r1-3', inputRef: undefined };
    if (snapshots === 3) return { inputReady: false, inputRef: undefined };
  });
  page.state.mode = 'chat';
  const { turn } = startStartupTest(page);
  await waitFor(turn, 'waiting');
  assert.equal(page.state.opens, 1);
  const startup = turn.startup;
  assert.ok(startup);
  assert.equal(startup.recovered, false);
  assert.equal(startup.firstFailure, undefined);
  assert.equal(startup.samples.length, 4);
  assert.deepEqual(
    startup.samples.map(({ mode, inputReady, inputControl, taskControl }) => [
      mode,
      inputReady,
      inputControl,
      taskControl,
    ]),
    [
      ['unknown', true, false, false],
      ['chat', true, false, true],
      ['task', false, false, false],
      ['task', true, true, false],
    ],
  );
  assert.ok((startup.readyMs ?? -1) >= (startup.samples.at(-1)?.elapsedMs ?? 0));
  assert.equal(JSON.stringify(startup).includes(home), false);
  assert.equal(JSON.stringify(startup).includes('r1-1'), false);
  assert.equal(
    page.calls.findIndex((call) => call.name === 'browser_type'),
    6,
  );
  page.complete('完成');
  await waitFor(turn, 'completed');
});

test('opens one fresh tab on the same account only after rechecking the safe original tab', async () => {
  const page = fixture((_, { opens }) => {
    if (opens === 1) return { inputReady: false, inputRef: undefined };
  });
  const originalTab = page.state.tabId;
  const { turn } = startStartupTest(page);
  await waitFor(turn, 'waiting');
  const opens = page.calls.filter((call) => call.name === 'browser_open_tab');
  assert.equal(opens.length, 2);
  const recovery = opens[1];
  assert.ok(recovery);
  assert.equal(recovery.tabId, originalTab);
  assert.deepEqual(recovery.args, {
    url: home,
    waitUntil: 'domcontentloaded',
    activate: true,
    geminiStartupRecovery: true,
  });
  assert.notEqual(turn.tabId, originalTab);
  const confirmation = page.calls[page.calls.indexOf(recovery) - 1];
  assert.equal(confirmation?.name, 'browser_snapshot');
  assert.equal(confirmation.tabId, originalTab);
  assert.deepEqual(
    page.calls.filter((call) => call.name === 'browser_type').map((call) => call.tabId),
    [turn.tabId],
  );
  assert.equal(page.state.clicks, 1);
  assert.equal(turn.startup?.firstFailure, 'input_unavailable');
  assert.equal(turn.startup?.recovered, true);
  assert.equal(turn.startup?.samples.filter(({ attempt }) => attempt === 1).length, 46);
  assert.equal(turn.startup?.samples.filter(({ attempt }) => attempt === 2).length, 1);
  page.complete('完成');
  await waitFor(turn, 'completed');
});

test('uses the original tab when final readiness confirmation succeeds', async () => {
  const page = fixture((_, { snapshots }) => {
    if (snapshots <= 45) return { mode: 'unknown', inputRef: undefined };
  });
  const { turn } = startStartupTest(page);
  await waitFor(turn, 'waiting');
  assert.equal(page.state.opens, 1);
  assert.equal(turn.startup?.firstFailure, 'mode_unknown');
  assert.equal(turn.startup?.recovered, false);
  assert.equal(turn.startup?.samples.length, 46);
  page.complete('完成');
  await waitFor(turn, 'completed');
});

const refusedRecovery = [
  ['draft_present', 'paused', { inputText: ' ' }],
  ['history_changed', 'failed', { replyCount: 1 }],
  ['page_changed', 'paused', { url: home.replace('/u/2/', '/u/3/') }],
  ['auth', 'paused', { blocked: 'auth' }],
  ['approval', 'paused', { blocked: 'approval' }],
  ['error', 'failed', { blocked: 'error' }],
  ['page_busy', 'failed', { generating: true }],
] satisfies [string, CloudTurn['status'], Partial<GeminiObservation>][];

for (const [reason, status, changed] of refusedRecovery) {
  test(`does not reopen a first tab when its safety recheck sees ${reason}`, async () => {
    const page = fixture((_, { snapshots }) => ({
      mode: 'unknown',
      inputRef: undefined,
      ...(snapshots === 46 ? changed : {}),
    }));
    const { turn } = startStartupTest(page);
    await waitFor(turn, status);
    assert.equal(turn.message, reason);
    assert.equal(turn.startup?.firstFailure, 'mode_unknown');
    assert.equal(page.state.opens, 1);
    assert.equal(
      page.calls.some((call) => call.name === 'browser_type'),
      false,
    );
    assert.equal(page.state.clicks, 0);
  });
}

test('reports distinct readiness failures and caps safe startup recovery at one replacement', async () => {
  const page = fixture((_, { opens }) => ({
    mode: opens === 1 ? 'chat' : 'task',
    inputRef: undefined,
  }));
  const { turn } = startStartupTest(page);
  await waitFor(turn, 'failed');
  assert.equal(turn.startup?.firstFailure, 'task_control_unavailable');
  assert.equal(turn.message, 'input_control_unavailable');
  assert.equal(turn.startup?.recovered, false);
  assert.equal(turn.startup?.samples.length, 91);
  assert.equal(page.state.opens, 2);
  assert.equal(
    page.calls.some((call) => call.name === 'browser_type'),
    false,
  );
});

test('does not reopen if the original home was generating earlier in the readiness wait', async () => {
  const page = fixture((_, { snapshots }) => ({
    mode: 'unknown',
    inputRef: undefined,
    generating: snapshots === 1,
  }));
  const { turn } = startStartupTest(page);
  await waitFor(turn, 'failed');
  assert.equal(turn.message, 'page_busy');
  assert.equal(page.state.opens, 1);
  assert.equal(
    page.calls.some((call) => call.name === 'browser_type'),
    false,
  );
});

for (const [reason, message] of [
  ['human_controlled', '浏览器由用户控制。'],
  ['page_changed', 'Gemini 启动页面已变化。'],
]) {
  test(`does not reopen when the desktop reports ${reason} between recovery calls`, async () => {
    const page = fixture(() => ({ mode: 'unknown', inputRef: undefined }));
    const invoke = page.driver.invoke.bind(page.driver);
    page.driver.invoke = (call, signal) => {
      if (call.args.geminiStartupRecovery) return Promise.reject(new Error(message));
      return invoke(call, signal);
    };
    const { turn } = startStartupTest(page);
    await waitFor(turn, 'paused');
    assert.equal(turn.message, reason);
    assert.equal(page.state.opens, 1);
    assert.equal(
      page.calls.some((call) => call.name === 'browser_type'),
      false,
    );
  });
}

test('does not reopen if startup is revoked while the original safety observation is in flight', async () => {
  const abort = new AbortController();
  const page = fixture((_, { snapshots }) => {
    if (snapshots === 46) abort.abort();
    return { mode: 'unknown', inputRef: undefined };
  });
  const { turn } = startStartupTest(page, abort.signal);
  await waitFor(turn, 'stopped');
  assert.equal(page.state.opens, 1);
  assert.equal(
    page.calls.some((call) => call.name === 'browser_type'),
    false,
  );
});

test('never applies startup recovery to a follow-up or a first turn after typing begins', async () => {
  let hideInput = false;
  const page = fixture((observed) => {
    if (hideInput) return { inputReady: false, inputRef: undefined };
    if (observed.inputText) return { blocked: 'approval' };
  });
  const blocked = startStartupTest(page);
  await waitFor(blocked.turn, 'paused');
  assert.equal(blocked.turn.message, 'approval');
  assert.equal(page.state.opens, 1);
  assert.equal(page.calls.filter((call) => call.name === 'browser_type').length, 1);

  const followup = fixture(() => {
    if (hideInput) return { inputReady: false, inputRef: undefined };
  });
  const { turn, turns } = startStartupTest(followup);
  await waitFor(turn, 'waiting');
  followup.complete('完成');
  await waitFor(turn, 'completed');
  hideInput = true;
  const second = turns.followUp({
    projectId,
    requestId: 'next',
    turnId: turn.turnId,
    promptText: '继续',
  });
  await waitFor(second, 'failed');
  assert.equal(second.startup, undefined);
  assert.equal(second.message, 'input_unavailable');
  assert.equal(followup.state.opens, 1);
  assert.equal(followup.state.clicks, 1);
});

test('a request sends once and a closed tab is reopened for the original third turn', async () => {
  const page = fixture();
  const turns = createGeminiTurns({
    createDriver: () => page.driver,
    fastPollMs: 5,
    preparePollMs: 1,
  });
  const input = {
    projectId,
    requestId: 'first',
    branchName: 'test',
    promptText: '记住 8416',
    entryUrl: home,
  };
  const first = turns.start(input);
  assert.equal(turns.start(input).turnId, first.turnId);
  await waitFor(first, 'waiting');
  page.complete('已记住');
  await waitFor(first, 'completed');

  const secondRequest = {
    projectId,
    requestId: 'second',
    turnId: first.turnId,
    promptText: '刚才的号码？',
  };
  const second = turns.followUp(secondRequest);
  assert.equal(turns.followUp(secondRequest).turnId, second.turnId);
  assert.throws(() => turns.followUp({ ...secondRequest, requestId: 'concurrent' }), {
    code: 'CLOUD_TURN_NOT_READY',
  });
  await waitFor(second, 'waiting');
  page.complete('8416');
  await waitFor(second, 'completed');
  assert.equal(second.replyText, '8416');

  page.state.closed = true;
  page.state.hydrate = 55;
  page.state.draft = '保留人工草稿';
  const blocked = turns.followUp({
    projectId,
    requestId: 'third-blocked',
    turnId: second.turnId,
    promptText: '把号码倒序输出。',
  });
  await waitFor(blocked, 'paused');
  assert.equal(blocked.message, 'draft_present');
  assert.equal(blocked.canFollowUp, true);
  assert.equal(page.state.clicks, 2);
  assert.equal(page.state.draft, '保留人工草稿');
  page.state.draft = '';
  const third = turns.followUp({
    projectId,
    requestId: 'third',
    turnId: blocked.turnId,
    promptText: '把号码倒序输出。',
  });
  await waitFor(third, 'waiting');
  page.complete('6148');
  await waitFor(third, 'completed');
  assert.equal(third.sessionUrl, first.sessionUrl);
  assert.equal(third.sessionUrl, thread);
  assert.equal(third.replyText, '6148');
  assert.equal(third.turnCount, 3);
  assert.deepEqual(
    page.calls.filter((call) => call.name === 'browser_open_tab').map((call) => call.args),
    [
      { url: home, waitUntil: 'domcontentloaded', activate: true },
      { url: thread, waitUntil: 'domcontentloaded', activate: false, geminiRestore: true },
    ],
  );
  assert.equal(page.state.clicks, 3);
  const reopenedSnapshots = page.calls.filter(
    (call) => call.tabId === third.tabId && call.name === 'browser_snapshot',
  );
  assert.ok(reopenedSnapshots.length >= 55);
  assert.deepEqual(turns.status(projectId), [third]);
  assert.deepEqual(turns.status('other-project'), []);
  assert.throws(() => turns.stop({ projectId: 'other-project', turnId: third.turnId }), {
    code: 'CLOUD_TURN_NOT_FOUND',
  });
});

test('a lost click is uncertain and read-only recheck never resubmits', async () => {
  const page = fixture();
  page.state.lostClick = true;
  page.state.hideSubmitted = true;
  const turns = createGeminiTurns({
    createDriver: () => page.driver,
    fastPollMs: 5,
    confirmMs: 20,
  });
  const chosenHome = 'https://gemini.google.com/u/2/app';
  const turn = turns.start({
    projectId,
    requestId: 'lost',
    branchName: 'test',
    promptText: 'one',
    entryUrl: chosenHome,
  });
  await waitFor(turn, 'uncertain');
  assert.equal(page.state.clicks, 1);
  const before = page.calls.length;
  page.state.hideSubmitted = false;
  page.complete('answer');
  turns.recheck({ projectId, turnId: turn.turnId });
  await waitFor(turn, 'completed');
  assert.equal(turn.replyText, 'answer');
  assert.ok(page.calls.slice(before).every((call) => call.name === 'browser_snapshot'));
});

test('stopping during a confirmed turn stops sampling and preserves read-only recheck', async () => {
  const page = fixture();
  const turns = createGeminiTurns({ createDriver: () => page.driver, fastPollMs: 15 });
  const turn = turns.start({
    projectId,
    requestId: 'stop',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitFor(turn, 'waiting');
  turns.stop({ projectId, turnId: turn.turnId });
  const count = page.calls.length;
  page.state.controlled = true;
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  assert.equal(page.calls.length, count);
  assert.equal(turn.status, 'stopped');
  page.state.controlled = false;
  page.complete('result');
  turns.recheck({ projectId, turnId: turn.turnId });
  await waitFor(turn, 'completed');
  assert.equal(page.state.clicks, 1);
});

test('unconfirmed mode and foreign accounts produce no typed or sent input', async () => {
  const page = fixture();
  page.state.mode = 'unknown';
  const result = await launchCloudSession(
    {
      branchName: 'test',
      promptText: 'one',
      provider: geminiWebProvider,
      sessionKind: 'task',
      mode: 'auto-send',
      entryUrl: home,
      maxInputAttempts: 2,
      pollIntervalMs: 1,
    },
    page.driver,
  );
  assert.equal(result.status, 'fallback_clipboard');
  assert.ok(
    page.calls.every(
      (call) => call.name === 'browser_open_tab' || call.name === 'browser_snapshot',
    ),
  );

  const turns = createGeminiTurns({ createDriver: () => page.driver });
  assert.throws(
    () =>
      turns.start({
        projectId,
        requestId: 'invalid',
        branchName: 'test',
        promptText: 'one',
        entryUrl: 'http://gemini.google.com/app',
      }),
    { code: 'CLOUD_GEMINI_ENTRY_INVALID' },
  );
});

test('the Gemini restore IPC hint is limited to background opens of an original thread', async () => {
  const { calls, driver } = fixture();
  const options = { driver, onTab: () => undefined, signal: new AbortController().signal };
  await openGeminiPage({ ...options, url: home, activate: false });
  await openGeminiPage({ ...options, url: thread, activate: true });
  await assert.rejects(
    openGeminiPage({ ...options, url: 'https://example.com/app/abcdef', activate: false }),
  );
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ args }) => !Object.hasOwn(args, 'geminiRestore')));
  assert.equal(
    desktopBrowserArgs.browser_open_tab.safeParse({
      url: thread,
      activate: false,
      geminiRestore: true,
    }).success,
    true,
  );
  assert.equal(
    desktopBrowserArgs.browser_open_tab.safeParse({
      url: thread,
      activate: false,
      geminiRestore: false,
    }).success,
    false,
  );
});

test('an exact background restore receipt binds the new tab before pausing', async () => {
  for (const reason of ['human_controlled', 'approval']) {
    const tabId = randomUUID();
    let bound: string | undefined;
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        assert.equal(call.args.geminiRestore, true);
        return { text: `tabId: ${tabId}\ngemini-restore: ${reason}` };
      },
    };
    await assert.rejects(
      openGeminiPage({
        driver,
        url: thread,
        activate: false,
        signal: new AbortController().signal,
        onTab: (id) => {
          bound = id;
        },
      }),
      { reason },
    );
    assert.equal(bound, tabId);
  }
});

test('embedded restore text and receipts outside an eligible background restore cannot pause a tab', async () => {
  const tabId = randomUUID();
  const receipt = `tabId: ${tabId}\ngemini-restore: approval`;
  let text = `tabId: ${tabId}\n已打开 ${thread}\n页面标题：Gemini\ngemini-restore: approval`;
  const options = {
    driver: {
      async invoke() {
        return { text };
      },
    },
    url: thread,
    activate: false,
    signal: new AbortController().signal,
    onTab: () => undefined,
  };
  const opened = await openGeminiPage(options);
  assert.equal(opened.tabId, tabId);

  text = `${receipt}\n`;
  await assert.rejects(openGeminiPage(options), { reason: 'page_changed' });
  text = receipt;
  await assert.rejects(openGeminiPage({ ...options, activate: true }), { reason: 'page_changed' });
  await assert.rejects(openGeminiPage({ ...options, url: home }), { reason: 'page_changed' });
  text = `tabId: ${'-'.repeat(36)}\ngemini-restore: approval`;
  await assert.rejects(openGeminiPage(options), { reason: 'page_changed' });
});

for (const generating of [true, false]) {
  test(`a matching extra pair ${generating ? 'during generation' : 'after generation'} waits for correct history`, async () => {
    const page = fixture();
    const turns = createGeminiTurns({
      createDriver: () => page.driver,
      fastPollMs: 5,
      preparePollMs: 1,
    });
    const turn = turns.start({
      projectId: `gemini-transient-${generating}`,
      requestId: 'first',
      branchName: 'test',
      promptText: 'one',
      entryUrl: home,
    });
    await waitFor(turn, 'waiting');
    page.state.generating = generating;
    page.state.historyOverride = {
      userCount: 2,
      replyCount: 2,
      lastUserText: 'one',
      lastReplyText: 'Do not show this extra reply',
    };
    const observationsBefore = page.calls.length;
    const deadline = Date.now() + 1_000;
    while (page.calls.length < observationsBefore + 2 && Date.now() < deadline) {
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
    }
    assert.ok(page.calls.length >= observationsBefore + 2);
    assert.equal(turn.status, 'waiting');
    assert.equal(turn.replyText, undefined);

    page.state.historyOverride = undefined;
    page.complete('original result');
    await waitFor(turn, 'completed');
    assert.equal(turn.replyText, 'original result');
    assert.equal(page.state.clicks, 1);
    assert.equal(page.state.opens, 1);
  });
}

test('an extra distinct user message is an immediate history conflict', async () => {
  const page = fixture();
  const turns = createGeminiTurns({
    createDriver: () => page.driver,
    fastPollMs: 5,
    preparePollMs: 1,
  });
  const turn = turns.start({
    projectId: 'gemini-conflict',
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitFor(turn, 'waiting');
  page.state.generating = false;
  page.state.historyOverride = {
    userCount: 2,
    replyCount: 2,
    lastUserText: 'an unrelated user message',
  };
  await waitFor(turn, 'uncertain', 1_000);
  assert.equal(turn.message, 'history_changed');
  assert.equal(turn.replyText, undefined);
  assert.equal(page.state.clicks, 1);
});

test('a matching extra pair that persists is a history conflict after the grace window', async () => {
  const page = fixture();
  const turns = createGeminiTurns({
    createDriver: () => page.driver,
    fastPollMs: 50,
    preparePollMs: 1,
    historyDriftGraceMs: 175,
  });
  const turn = turns.start({
    projectId: 'gemini-persistent',
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitFor(turn, 'waiting');
  page.complete('Earlier single sample');
  await waitForBrowserCalls(page, page.calls.length + 1);
  assert.equal(turn.status, 'waiting');
  page.state.historyOverride = { userCount: 2, replyCount: 2, lastUserText: 'one' };
  await waitFor(turn, 'uncertain');
  assert.equal(turn.message, 'history_changed');
  assert.equal(turn.replyText, undefined);
  assert.equal(page.state.clicks, 1);
});

test('the exact browser verification marker pauses without another browser operation', async () => {
  const calls: CloudSessionDriverCall[] = [];
  const driver: CloudSessionBrowserDriver = {
    async invoke(call) {
      calls.push(call);
      throw new Error('GEMINI_VERIFICATION_REQUIRED');
    },
  };
  const turns = createGeminiTurns({ createDriver: () => driver });
  const turn = turns.start({
    projectId: 'gemini-wall',
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitFor(turn, 'paused');
  assert.equal(turn.message, 'verification_required');
  turns.recheck({ projectId: 'gemini-wall', turnId: turn.turnId });
  assert.deepEqual(
    calls.map(({ name }) => name),
    ['browser_open_tab'],
  );
  assert.equal(
    geminiFailureReason(new Error('page text GEMINI_VERIFICATION_REQUIRED')),
    'browser_unavailable',
  );
});

test('verification reported by the send click stops further automatic observations', async () => {
  const page = fixture();
  const driver: CloudSessionBrowserDriver = {
    async invoke(call, signal) {
      const result = await page.driver.invoke(call, signal);
      if (call.name === 'browser_click') throw new Error('GEMINI_VERIFICATION_REQUIRED');
      return result;
    },
  };
  const turns = createGeminiTurns({ createDriver: () => driver, preparePollMs: 1 });
  const turn = turns.start({
    projectId: 'gemini-wall-after-click',
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitFor(turn, 'paused');
  assert.equal(turn.message, 'verification_required');
  assert.equal(page.calls.at(-1)?.name, 'browser_click');
  assert.equal(page.state.clicks, 1);
});

const firstTurnDuplicate = {
  userCount: 2,
  replyCount: 2,
  lastUserText: 'one',
  lastReplyText: 'Extra node that must never be returned',
};

async function waitForBrowserCalls(page: ReturnType<typeof fixture>, target: number) {
  const deadline = Date.now() + 1_000;
  while (page.calls.length < target && Date.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
  assert.ok(page.calls.length >= target);
}

function injectFirstDuplicate(page: ReturnType<typeof fixture>): CloudSessionBrowserDriver {
  return {
    async invoke(call, signal) {
      const result = await page.driver.invoke(call, signal);
      if (call.name === 'browser_click') page.state.historyOverride = firstTurnDuplicate;
      return result;
    },
  };
}

function assertSingleDispatch(page: ReturnType<typeof fixture>) {
  const writes = page.calls.filter(({ name }) => name !== 'browser_snapshot');
  assert.deepEqual(
    writes.map(({ name }) => name),
    ['browser_open_tab', 'browser_type', 'browser_click'],
  );
}

test('the first observation after a click can wait for one attributable extra pair to disappear', async () => {
  const page = fixture();
  const turns = createGeminiTurns({
    createDriver: () => injectFirstDuplicate(page),
    preparePollMs: 1,
    fastPollMs: 10,
  });
  const turn = turns.start({
    projectId: 'gemini-no-initial-ack',
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitForBrowserCalls(page, 7);
  assert.equal(turn.status, 'submitting');
  assert.equal(turn.sessionUrl, undefined);
  assert.equal(turn.replyText, undefined);
  page.state.historyOverride = undefined;
  page.complete('Original confirmed reply');
  await waitFor(turn, 'completed');
  assert.equal(turn.sessionUrl, thread);
  assert.equal(turn.replyText, 'Original confirmed reply');
  assertSingleDispatch(page);
});

test('one matching extra pair can settle after the former three-second cutoff', async () => {
  const page = fixture();
  const turns = createGeminiTurns({
    createDriver: () => page.driver,
    preparePollMs: 1,
    fastPollMs: 25,
  });
  const turn = turns.start({
    projectId: 'gemini-slow-duplicate',
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitFor(turn, 'waiting');
  page.state.generating = false;
  page.state.historyOverride = firstTurnDuplicate;
  await waitForBrowserCalls(page, page.calls.length + 1);
  await new Promise<void>((resolve) => setTimeout(resolve, 3_150));
  assert.equal(turn.status, 'waiting', turn.message);
  assert.equal(turn.replyText, undefined);
  page.state.historyOverride = undefined;
  page.complete('Late correct reply');
  await waitFor(turn, 'completed');
  assert.equal(turn.replyText, 'Late correct reply');
  assertSingleDispatch(page);
});

for (const { label, change, expected } of [
  {
    label: 'a different same-account thread',
    change: (page: ReturnType<typeof fixture>) => {
      page.state.historyOverride = undefined;
      page.state.url = `${home}/other-thread`;
      page.complete('Wrong thread reply');
    },
    expected: 'paused',
  },
  {
    label: 'a different account',
    change: (page: ReturnType<typeof fixture>) => {
      page.state.url = 'https://gemini.google.com/u/7/app/abcdef';
    },
    expected: 'paused',
  },
  {
    label: 'chat mode',
    change: (page: ReturnType<typeof fixture>) => {
      page.state.mode = 'chat';
    },
    expected: 'paused',
  },
  {
    label: 'a different last question',
    change: (page: ReturnType<typeof fixture>) => {
      page.state.historyOverride = { ...firstTurnDuplicate, lastUserText: 'different' };
    },
    expected: 'uncertain',
  },
] as const) {
  test(`a pending first acknowledgement rejects ${label}`, async () => {
    const page = fixture();
    const turns = createGeminiTurns({
      createDriver: () => injectFirstDuplicate(page),
      preparePollMs: 1,
      fastPollMs: 10,
    });
    const turn = turns.start({
      projectId: `gemini-provisional-${label}`,
      requestId: 'first',
      branchName: 'test',
      promptText: 'one',
      entryUrl: home,
    });
    await waitForBrowserCalls(page, 7);
    assert.equal(turn.status, 'submitting');
    change(page);
    await waitFor(turn, expected, 500);
    assert.equal(turn.message, expected === 'paused' ? 'page_changed' : 'history_changed');
    assert.equal(turn.sessionUrl, undefined);
    assert.equal(turn.replyText, undefined);
    assertSingleDispatch(page);
  });
}

test('a terminal candidate stays pinned during explicit read-only rechecks and cannot reopen its tab', async () => {
  const page = fixture();
  const projectId = 'gemini-recheck-provisional';
  const turns = createGeminiTurns({
    createDriver: () => injectFirstDuplicate(page),
    preparePollMs: 1,
    fastPollMs: 10,
    historyDriftGraceMs: 75,
  });
  const turn = turns.start({
    projectId,
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitFor(turn, 'uncertain');
  const action = { projectId, turnId: turn.turnId };
  assert.equal(turn.sessionUrl, undefined);
  page.state.historyOverride = undefined;
  page.complete('Original confirmed reply');

  page.state.url = `${home}/unrelated-thread`;
  turns.recheck(action);
  await waitFor(turn, 'paused');
  assert.equal(turn.message, 'page_changed');
  assert.equal(turn.replyText, undefined);

  page.state.closed = true;
  turns.recheck(action);
  await waitFor(turn, 'paused');
  assert.equal(turn.message, 'tab_detached');
  assert.equal(turn.sessionUrl, undefined);
  assertSingleDispatch(page);

  page.state.closed = false;
  page.state.url = thread;
  turns.recheck(action);
  await waitFor(turn, 'completed');
  assert.equal(turn.replyText, 'Original confirmed reply');
  assert.equal(turn.sessionUrl, thread);
  assertSingleDispatch(page);
});

test('a human taking control interrupts the duplicate inspection without another browser input', async () => {
  const page = fixture();
  const driver: CloudSessionBrowserDriver = {
    async invoke(call, signal) {
      if (page.state.controlled) throw new Error('浏览器由用户控制。');
      return page.driver.invoke(call, signal);
    },
  };
  const turns = createGeminiTurns({ createDriver: () => driver, preparePollMs: 1, fastPollMs: 15 });
  const turn = turns.start({
    projectId: 'gemini-duplicate-takeover',
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitFor(turn, 'waiting');
  page.state.historyOverride = firstTurnDuplicate;
  await waitForBrowserCalls(page, page.calls.length + 1);
  page.state.controlled = true;
  await waitFor(turn, 'paused');
  assert.equal(turn.message, 'human_controlled');
  assert.equal(turn.replyText, undefined);
  assertSingleDispatch(page);
});

test('revocation stops a pending duplicate inspection without another observation', async () => {
  const page = fixture();
  const auth = new AbortController();
  const turns = createGeminiTurns({
    createDriver: () => page.driver,
    preparePollMs: 1,
    fastPollMs: 15,
  });
  const turn = turns.start(
    {
      projectId: 'gemini-duplicate-revocation',
      requestId: 'first',
      branchName: 'test',
      promptText: 'one',
      entryUrl: home,
    },
    { driver: page.driver, signal: auth.signal },
  );
  await waitFor(turn, 'waiting');
  page.state.historyOverride = firstTurnDuplicate;
  await waitForBrowserCalls(page, page.calls.length + 1);
  auth.abort();
  assert.equal(turn.status, 'stopped');
  assert.equal(turn.replyText, undefined);
  const count = page.calls.length;
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  assert.equal(page.calls.length, count);
  assertSingleDispatch(page);
});

test('an unknown first frame followed by an extra generating pair outlasts the settled grace', async () => {
  const page = fixture();
  const driver: CloudSessionBrowserDriver = {
    async invoke(call, signal) {
      const result = await page.driver.invoke(call, signal);
      if (call.name === 'browser_click') {
        page.state.mode = 'unknown';
        page.state.historyOverride = {
          userCount: 1,
          replyCount: 1,
          lastUserText: 'one',
          lastReplyText: 'Still generating',
        };
      } else if (call.name === 'browser_snapshot' && page.state.mode === 'unknown') {
        page.state.mode = 'task';
        page.state.historyOverride = firstTurnDuplicate;
      }
      return result;
    },
  };
  const turns = createGeminiTurns({
    createDriver: () => driver,
    preparePollMs: 1,
    fastPollMs: 10,
    historyDriftGraceMs: 600,
    historyDriftSettledGraceMs: 70,
  });
  const turn = turns.start({
    projectId: 'gemini-long-generation',
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitForBrowserCalls(page, 8);
  await new Promise<void>((resolve) => setTimeout(resolve, 135));
  assert.equal(turn.status, 'submitting');
  assert.equal(turn.sessionUrl, undefined);
  assert.equal(turn.replyText, undefined);

  page.state.generating = false;
  await waitForBrowserCalls(page, page.calls.length + 1);
  assert.equal(turn.status, 'submitting');
  page.state.historyOverride = undefined;
  page.complete('Original settled reply');
  await waitFor(turn, 'completed');
  assert.equal(turn.sessionUrl, thread);
  assert.equal(turn.replyText, 'Original settled reply');
  assertSingleDispatch(page);
});

test('a duplicate that remains in generation stops at the original total history budget', async () => {
  const page = fixture();
  const projectId = 'gemini-persistent-generation';
  const turns = createGeminiTurns({
    createDriver: () => injectFirstDuplicate(page),
    preparePollMs: 1,
    fastPollMs: 10,
    historyDriftGraceMs: 160,
    historyDriftSettledGraceMs: 50,
  });
  const turn = turns.start({
    projectId,
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitForBrowserCalls(page, 7);
  const startedAt = performance.now();
  assert.equal(turn.status, 'submitting');
  await waitFor(turn, 'uncertain', 500);
  assert.ok(performance.now() - startedAt >= 100);
  assert.equal(turn.message, 'history_changed');
  assert.equal(turn.replyText, undefined);
  assert.equal(turn.sessionUrl, undefined);

  const before = page.calls.length;
  turns.recheck({ projectId, turnId: turn.turnId });
  await waitFor(turn, 'uncertain');
  assert.deepEqual(
    page.calls.slice(before).map(({ name }) => name),
    ['browser_snapshot'],
  );
  assertSingleDispatch(page);
});

test('generation flickering back on does not reset or suspend the original settled deadline', async () => {
  const page = fixture();
  const turns = createGeminiTurns({
    createDriver: () => page.driver,
    preparePollMs: 1,
    fastPollMs: 10,
    historyDriftGraceMs: 800,
    historyDriftSettledGraceMs: 120,
  });
  const turn = turns.start({
    projectId: 'gemini-generation-flicker',
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitFor(turn, 'waiting');
  page.state.generating = false;
  page.state.historyOverride = firstTurnDuplicate;
  await waitForBrowserCalls(page, page.calls.length + 1);
  assert.equal(turn.status, 'waiting');

  page.state.generating = true;
  await waitFor(turn, 'uncertain', 450);
  assert.equal(turn.message, 'history_changed');
  assert.equal(turn.replyText, undefined);
  assertSingleDispatch(page);
});

test('a follow-up can pass from an unfinished extra user node through an extra pair to the correct reply', async () => {
  const page = fixture();
  const promptText = 'Continue the same thread and return only the requested next result.';
  const driver: CloudSessionBrowserDriver = {
    async invoke(call, signal) {
      const result = await page.driver.invoke(call, signal);
      if (call.name === 'browser_click' && page.state.clicks === 2) {
        page.state.historyOverride = {
          userCount: 3,
          replyCount: 2,
          lastUserText: promptText,
          lastReplyText: '',
        };
      }
      return result;
    },
  };
  const turns = createGeminiTurns({ createDriver: () => driver, preparePollMs: 1, fastPollMs: 10 });
  const projectId = 'gemini-generating-unfinished-extra';
  const first = turns.start({
    projectId,
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitFor(first, 'waiting');
  page.complete('First original result');
  await waitFor(first, 'completed');

  const before = page.calls.length;
  const next = turns.followUp({ projectId, requestId: 'next', turnId: first.turnId, promptText });
  await waitForBrowserCalls(page, before + 6);
  assert.equal(next.status, 'submitting');
  assert.equal(next.replyText, undefined);

  page.state.historyOverride = {
    userCount: 3,
    replyCount: 3,
    lastUserText: promptText,
    lastReplyText: 'Extra reply must not surface',
  };
  await waitForBrowserCalls(page, page.calls.length + 1);
  assert.equal(next.status, 'submitting');
  assert.equal(next.replyText, undefined);

  page.state.historyOverride = undefined;
  page.complete('Second original result');
  await waitFor(next, 'completed');
  assert.equal(next.replyText, 'Second original result');
  assert.equal(next.sessionUrl, thread);
  assert.equal(next.turnCount, 2);
  assert.equal(page.state.opens, 1);
  assert.equal(page.state.clicks, 2);
  assert.equal(page.calls.filter(({ name }) => name === 'browser_type').length, 2);
});

test('an unfinished extra user node is rejected as soon as generation ends without a matching pair', async () => {
  const page = fixture();
  const turns = createGeminiTurns({
    createDriver: () => page.driver,
    preparePollMs: 1,
    fastPollMs: 10,
  });
  const turn = turns.start({
    projectId: 'gemini-unbalanced-settled',
    requestId: 'first',
    branchName: 'test',
    promptText: 'one',
    entryUrl: home,
  });
  await waitFor(turn, 'waiting');
  page.state.historyOverride = {
    userCount: 2,
    replyCount: 1,
    lastUserText: 'one',
    lastReplyText: '',
  };
  await waitForBrowserCalls(page, page.calls.length + 1);
  assert.equal(turn.status, 'waiting');
  page.state.generating = false;

  await waitFor(turn, 'uncertain', 500);
  assert.equal(turn.message, 'history_changed');
  assert.equal(turn.replyText, undefined);
  assertSingleDispatch(page);
});

for (const invalidHistory of [
  { lastUserText: 'different question', lastReplyText: '' },
  { lastUserText: 'one', lastReplyText: 'An already present reply' },
]) {
  test(`an unfinished extra user node rejects ${invalidHistory.lastReplyText ? 'an existing reply' : 'a different question'}`, async () => {
    const page = fixture();
    const turns = createGeminiTurns({
      createDriver: () => page.driver,
      preparePollMs: 1,
      fastPollMs: 10,
    });
    const turn = turns.start({
      projectId: `gemini-unbalanced-invalid-${Boolean(invalidHistory.lastReplyText)}`,
      requestId: 'first',
      branchName: 'test',
      promptText: 'one',
      entryUrl: home,
    });
    await waitFor(turn, 'waiting');
    page.state.historyOverride = { userCount: 2, replyCount: 1, ...invalidHistory };
    await waitFor(turn, 'uncertain', 500);
    assert.equal(turn.message, 'history_changed');
    assert.equal(turn.replyText, undefined);
    assertSingleDispatch(page);
  });
}

test('wave dismisses only a known draft picker and rechecks the mode without sending', async () => {
  for (const known of [true, false]) {
    let open = true;
    const page = fixture((observed) => ({
      mentionsOpen: open ? true : undefined,
      neonSelected: true,
      taskRef: !open && observed.mode === 'chat' ? 'r1-3' : undefined,
    }));
    page.state.mode = 'chat';
    page.state.draft = known ? 'T09 @' : 'unknown';
    const result = await launchCloudSession(
      {
        branchName: 'test',
        promptText: 'T09 @',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        entryUrl: home,
        wavePrefills: new Map(),
        maxInputAttempts: 5,
        pollIntervalMs: 1,
      },
      {
        async invoke(call, signal) {
          if (call.name === 'browser_press_key') {
            assert.equal(call.tabId, page.state.tabId);
            assert.equal(call.args.key, 'Escape');
            assert.equal(call.args.geminiMentionDraft, 'T09 @');
            assert.ok(open && known);
            open = false;
            return {};
          }
          return page.driver.invoke(call, signal);
        },
      },
    );
    assert.equal(result.status, known ? 'prefilled' : 'fallback_clipboard');
    assert.equal(open, !known);
    assert.equal(page.state.clicks, 0);
    assert.equal(page.state.draft, known ? 'T09 @' : 'unknown');
  }
});

test('wave retries slow controls on the same tab with bounded backoff and never sends', async () => {
  for (const scenario of ['ready', 'exhausted', 'edited', 'cancel', 'history', 'model']) {
    const delays: number[] = [];
    const controller = new AbortController();
    const page = fixture(() => ({
      inputReady:
        scenario === 'model' ||
        (scenario === 'ready' && delays.length === 3) ||
        (delays.length > 0 && ['edited', 'history'].includes(scenario)),
      neonSelected: scenario !== 'model' || delays.length === 2,
    }));
    const result = launchCloudSession(
      {
        branchName: 'slow',
        promptText: 'T13',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        wavePrefills: new Map(),
        entryUrl: home,
        maxInputAttempts: 1,
        pollIntervalMs: 1,
        signal: controller.signal,
        async waitForPrefillRetry(ms: number) {
          delays.push(ms);
          if (scenario === 'edited') page.state.draft = 'personal';
          if (scenario === 'cancel') controller.abort();
          if (scenario === 'history') page.state.userCount = 1;
        },
      },
      page.driver,
    );
    if (scenario === 'cancel') await assert.rejects(result);
    else
      assert.equal(
        (await result).status,
        ['ready', 'model'].includes(scenario) ? 'prefilled' : 'fallback_clipboard',
      );
    assert.deepEqual(
      delays,
      [3000, 6000, 12000].slice(
        0,
        scenario === 'model' ? 2 : ['ready', 'exhausted'].includes(scenario) ? 3 : 1,
      ),
    );
    assert.equal(page.state.opens, 1);
    assert.equal(page.state.clicks, 0);
    assert.equal(
      page.calls.filter((c) => c.name === 'browser_type').length,
      ['ready', 'model'].includes(scenario) ? 1 : 0,
    );
    if (scenario === 'edited') assert.equal(page.state.draft, 'personal');
  }
});

test('busy first observation and slow model share a retry budget on a reused tab', async () => {
  const waits: number[] = [];
  const page = fixture(() => ({ neonSelected: waits.length === 3 }));
  const result = await launchCloudSession(
    {
      branchName: 'slow',
      promptText: 'T13',
      provider: geminiWebProvider,
      sessionKind: 'task',
      mode: 'prefill',
      wavePrefills: new Map(),
      entryUrl: home,
      retryTabId: page.state.tabId,
      pollIntervalMs: 1,
      async waitForPrefillRetry(ms) {
        waits.push(ms);
      },
    },
    {
      async invoke(call, signal) {
        if (call.name === 'browser_snapshot' && waits.length < 2)
          throw new Error('该浏览器标签正在处理上一条操作，请稍后重试。');
        return page.driver.invoke(call, signal);
      },
    },
  );
  assert.equal(result.status, 'prefilled');
  assert.deepEqual(waits, [3000, 6000, 12000]);
  assert.equal(page.state.opens, 0);
  assert.equal(page.state.clicks, 0);
  assert.equal(page.calls.filter((c) => c.name === 'browser_type').length, 1);
});
