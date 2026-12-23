/**
 * @file 验证终端选择的会话与运行时隔离，以及工作台空态自动创建状态机边界。
 * @implementation 直接检验 UI reducer 与自动创建守卫，覆盖首进建 1 个、StrictMode 去重、关最后一个不复活、切项目/重开面板恢复、能力不可用与失败止损。
 * @updated 2026-12-22T18:05:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTerminalAutoCreateScopeKey,
  INITIAL_TERMINAL_AUTO_CREATE_STATE,
  shouldAutoCreateTerminal,
  terminalAutoCreateReducer,
  terminalSelectionReducer,
  type TerminalAutoCreateInput,
} from './terminal-ui-state';

function makeAutoCreateInput(
  overrides: Partial<TerminalAutoCreateInput> = {},
): TerminalAutoCreateInput {
  return {
    enabled: true,
    visible: true,
    scopeKey: buildTerminalAutoCreateScopeKey({
      runtimeId: 'runtime-a',
      projectId: 'project-1',
      sessionId: 'session-1',
      expectedWorkspaceId: 'ws-1',
    }),
    runtimeReady: true,
    capabilitiesAvailable: true,
    canCreate: true,
    listLoading: false,
    listError: false,
    listLoaded: true,
    terminalCount: 0,
    createPending: false,
    ...overrides,
  };
}

test('terminal choices stay isolated by session and late old-runtime selection is ignored', () => {
  const initial = {
    runtimeId: 'runtime-a',
    sessions: { first: 'terminal-one', second: 'terminal-two' },
  };
  const selected = terminalSelectionReducer(initial, {
    type: 'select',
    runtimeId: 'runtime-a',
    sessionId: 'first',
    terminalId: 'terminal-three',
  });
  assert.deepEqual(selected.sessions, { first: 'terminal-three', second: 'terminal-two' });
  assert.deepEqual(initial.sessions, { first: 'terminal-one', second: 'terminal-two' });
  const switched = terminalSelectionReducer(selected, { type: 'runtime', runtimeId: 'runtime-b' });
  assert.deepEqual(switched, { runtimeId: 'runtime-b', sessions: {} });
  assert.equal(
    terminalSelectionReducer(switched, {
      type: 'select',
      runtimeId: 'runtime-a',
      sessionId: 'first',
      terminalId: 'terminal-old',
    }),
    switched,
  );
});

test('closing the last terminal removes only that session selection', () => {
  const initial = {
    runtimeId: 'runtime-a',
    sessions: { first: 'terminal-one', second: 'terminal-two' },
  };
  assert.deepEqual(
    terminalSelectionReducer(initial, {
      type: 'select',
      runtimeId: 'runtime-a',
      sessionId: 'first',
    }).sessions,
    { second: 'terminal-two' },
  );
});

test('auto-create triggers once when entering an empty visible terminal scope and blocks StrictMode double invoke', () => {
  const input = makeAutoCreateInput();
  const scopeKey = input.scopeKey;
  assert.ok(scopeKey);

  // First effect pass: eligible -> start synchronously.
  assert.equal(shouldAutoCreateTerminal(INITIAL_TERMINAL_AUTO_CREATE_STATE, input), true);
  const started = terminalAutoCreateReducer(INITIAL_TERMINAL_AUTO_CREATE_STATE, {
    type: 'start',
    scopeKey,
  });

  // Simulated React StrictMode second effect pass before mutation settles: must NOT trigger again.
  assert.equal(shouldAutoCreateTerminal(started, input), false);

  // Even after mutation settles, before list query updates terminalCount, same scope must NOT re-trigger.
  const succeeded = terminalAutoCreateReducer(started, { type: 'succeed', scopeKey });
  assert.equal(shouldAutoCreateTerminal(succeeded, input), false);
});

test('closing the last terminal records userDismissedEmpty and does not resurrect', () => {
  const input = makeAutoCreateInput();
  const scopeKey = input.scopeKey;
  assert.ok(scopeKey);

  const dismissed = terminalAutoCreateReducer(INITIAL_TERMINAL_AUTO_CREATE_STATE, {
    type: 'dismiss-empty',
    scopeKey,
  });
  assert.equal(dismissed.userDismissedEmptyScopeKey, scopeKey);
  assert.equal(shouldAutoCreateTerminal(dismissed, input), false);
});

test('switching project or workspace scope re-enables auto-create', () => {
  const scopeA = buildTerminalAutoCreateScopeKey({
    runtimeId: 'runtime-a',
    projectId: 'project-a',
    sessionId: 'session-a',
    expectedWorkspaceId: 'ws-a',
  });
  const scopeB = buildTerminalAutoCreateScopeKey({
    runtimeId: 'runtime-a',
    projectId: 'project-b',
    sessionId: 'session-b',
    expectedWorkspaceId: 'ws-b',
  });
  assert.ok(scopeA);
  assert.ok(scopeB);
  assert.notEqual(scopeA, scopeB);

  const dismissedA = terminalAutoCreateReducer(INITIAL_TERMINAL_AUTO_CREATE_STATE, {
    type: 'dismiss-empty',
    scopeKey: scopeA,
  });
  assert.equal(
    shouldAutoCreateTerminal(dismissedA, makeAutoCreateInput({ scopeKey: scopeA })),
    false,
  );

  const switchedToB = terminalAutoCreateReducer(dismissedA, {
    type: 'scope-changed',
    scopeKey: scopeB,
  });
  assert.equal(
    shouldAutoCreateTerminal(switchedToB, makeAutoCreateInput({ scopeKey: scopeB })),
    true,
  );
});

test('hiding and reopening the terminal tab or bottom panel re-enables auto-create', () => {
  const input = makeAutoCreateInput();
  const scopeKey = input.scopeKey;
  assert.ok(scopeKey);

  const dismissed = terminalAutoCreateReducer(INITIAL_TERMINAL_AUTO_CREATE_STATE, {
    type: 'dismiss-empty',
    scopeKey,
  });
  assert.equal(shouldAutoCreateTerminal(dismissed, input), false);

  const hidden = terminalAutoCreateReducer(dismissed, { type: 'visibility-hidden' });
  assert.equal(shouldAutoCreateTerminal(hidden, makeAutoCreateInput({ visible: false })), false);
  assert.equal(shouldAutoCreateTerminal(hidden, input), true);
});

test('auto-create failure halts retries to prevent retry storms until scope or visibility resets', () => {
  const input = makeAutoCreateInput();
  const scopeKey = input.scopeKey;
  assert.ok(scopeKey);

  const started = terminalAutoCreateReducer(INITIAL_TERMINAL_AUTO_CREATE_STATE, {
    type: 'start',
    scopeKey,
  });
  const failed = terminalAutoCreateReducer(started, { type: 'fail', scopeKey });
  assert.equal(failed.failedScopeKey, scopeKey);
  assert.equal(failed.inFlightScopeKey, null);
  assert.equal(shouldAutoCreateTerminal(failed, input), false);

  // Reopening panel later clears failure latch so user can get a fresh attempt on next open.
  const reopened = terminalAutoCreateReducer(failed, { type: 'visibility-hidden' });
  assert.equal(shouldAutoCreateTerminal(reopened, input), true);
});

test('auto-create stays inert when capabilities are unavailable, list is loading/errored, or terminals exist', () => {
  assert.equal(
    shouldAutoCreateTerminal(
      INITIAL_TERMINAL_AUTO_CREATE_STATE,
      makeAutoCreateInput({ capabilitiesAvailable: false }),
    ),
    false,
  );
  assert.equal(
    shouldAutoCreateTerminal(
      INITIAL_TERMINAL_AUTO_CREATE_STATE,
      makeAutoCreateInput({ listLoading: true }),
    ),
    false,
  );
  assert.equal(
    shouldAutoCreateTerminal(
      INITIAL_TERMINAL_AUTO_CREATE_STATE,
      makeAutoCreateInput({ listError: true }),
    ),
    false,
  );
  assert.equal(
    shouldAutoCreateTerminal(
      INITIAL_TERMINAL_AUTO_CREATE_STATE,
      makeAutoCreateInput({ listLoaded: false }),
    ),
    false,
  );
  assert.equal(
    shouldAutoCreateTerminal(
      INITIAL_TERMINAL_AUTO_CREATE_STATE,
      makeAutoCreateInput({ terminalCount: 1 }),
    ),
    false,
  );
  assert.equal(
    shouldAutoCreateTerminal(
      INITIAL_TERMINAL_AUTO_CREATE_STATE,
      makeAutoCreateInput({ createPending: true }),
    ),
    false,
  );
  assert.equal(
    shouldAutoCreateTerminal(
      INITIAL_TERMINAL_AUTO_CREATE_STATE,
      makeAutoCreateInput({ canCreate: false }),
    ),
    false,
  );
  assert.equal(
    shouldAutoCreateTerminal(
      INITIAL_TERMINAL_AUTO_CREATE_STATE,
      makeAutoCreateInput({ visible: false }),
    ),
    false,
  );
  assert.equal(
    shouldAutoCreateTerminal(
      INITIAL_TERMINAL_AUTO_CREATE_STATE,
      makeAutoCreateInput({ enabled: false }),
    ),
    false,
  );
});
