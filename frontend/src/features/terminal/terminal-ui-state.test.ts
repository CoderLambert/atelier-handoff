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

import {
  findActiveTerminalGroup,
  getAdjacentTerminalPaneId,
  migrateLegacyTerminalSelection,
  terminalLayoutReducer,
  type TerminalLayoutState,
} from './terminal-ui-state';

const R_A = '11111111-1111-4111-8111-111111111111';
const R_B = '22222222-2222-4222-8222-222222222222';
const S_1 = '33333333-3333-4333-8333-333333333333';
const S_2 = '44444444-4444-4444-8444-444444444444';
const T_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const T_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const T_3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const T_4 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

test('terminalLayoutReducer splits horizontally/vertically, enforces uniqueness, and keeps focus on new pane', () => {
  let state: TerminalLayoutState = { runtimeId: R_A, sessions: {} };
  state = terminalLayoutReducer(state, {
    type: 'select',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_1,
  });
  assert.equal(state.sessions[S_1]?.activeTerminalId, T_1);
  assert.equal(state.sessions[S_1]?.groups.length, 1);
  assert.deepEqual(state.sessions[S_1]?.groups[0]?.terminalIds, [T_1]);

  // Split T_1 horizontally with T_2
  state = terminalLayoutReducer(state, {
    type: 'split',
    runtimeId: R_A,
    sessionId: S_1,
    anchorTerminalId: T_1,
    newTerminalId: T_2,
    orientation: 'horizontal',
  });
  const activeGroup = findActiveTerminalGroup(state.sessions[S_1]);
  assert.ok(activeGroup);
  assert.equal(activeGroup.orientation, 'horizontal');
  assert.deepEqual(activeGroup.terminalIds, [T_1, T_2]);
  assert.equal(state.sessions[S_1]?.activeTerminalId, T_2);

  // Split T_1 again with T_3 -> inserted right after T_1
  state = terminalLayoutReducer(state, {
    type: 'split',
    runtimeId: R_A,
    sessionId: S_1,
    anchorTerminalId: T_1,
    newTerminalId: T_3,
    orientation: 'horizontal',
  });
  assert.deepEqual(findActiveTerminalGroup(state.sessions[S_1])?.terminalIds, [T_1, T_3, T_2]);
  assert.equal(state.sessions[S_1]?.activeTerminalId, T_3);

  // Uniqueness invariant: splitting with an already-existing terminalId is a no-op
  const dupAttempt = terminalLayoutReducer(state, {
    type: 'split',
    runtimeId: R_A,
    sessionId: S_1,
    anchorTerminalId: T_1,
    newTerminalId: T_2,
    orientation: 'vertical',
  });
  assert.equal(dupAttempt, state);

  // Separate standalone terminal T_4 in a second group, then split it vertically
  state = terminalLayoutReducer(state, {
    type: 'select',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_4,
  });
  assert.equal(state.sessions[S_1]?.groups.length, 2);
  assert.deepEqual(findActiveTerminalGroup(state.sessions[S_1])?.terminalIds, [T_4]);
});

test('terminalLayoutReducer closes a single pane without destroying siblings and collapses empty groups', () => {
  let state: TerminalLayoutState = { runtimeId: R_A, sessions: {} };
  state = terminalLayoutReducer(state, {
    type: 'select',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_1,
  });
  state = terminalLayoutReducer(state, {
    type: 'split',
    runtimeId: R_A,
    sessionId: S_1,
    anchorTerminalId: T_1,
    newTerminalId: T_2,
    orientation: 'horizontal',
  });
  state = terminalLayoutReducer(state, {
    type: 'select',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_3,
  });
  // Focus back to T_2 in group 0
  state = terminalLayoutReducer(state, {
    type: 'select',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_2,
  });
  assert.equal(state.sessions[S_1]?.activeTerminalId, T_2);

  // Close T_2 -> T_1 remains in group 0 and receives focus
  state = terminalLayoutReducer(state, {
    type: 'remove',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_2,
  });
  assert.equal(state.sessions[S_1]?.activeTerminalId, T_1);
  assert.deepEqual(findActiveTerminalGroup(state.sessions[S_1])?.terminalIds, [T_1]);
  assert.equal(state.sessions[S_1]?.groups.length, 2);

  // Close T_1 -> group 0 drops, focus shifts to T_3 in remaining group
  state = terminalLayoutReducer(state, {
    type: 'remove',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_1,
  });
  assert.equal(state.sessions[S_1]?.activeTerminalId, T_3);
  assert.equal(state.sessions[S_1]?.groups.length, 1);

  // Close T_3 -> session entry removed cleanly
  state = terminalLayoutReducer(state, {
    type: 'remove',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_3,
  });
  assert.equal(state.sessions[S_1], undefined);
});

test('terminalLayoutReducer reconciles against live server records and resets on runtime switch', () => {
  let state: TerminalLayoutState = { runtimeId: R_A, sessions: {} };
  state = terminalLayoutReducer(state, {
    type: 'select',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_1,
  });
  state = terminalLayoutReducer(state, {
    type: 'split',
    runtimeId: R_A,
    sessionId: S_1,
    anchorTerminalId: T_1,
    newTerminalId: T_2,
    orientation: 'horizontal',
  });

  // Server reports T_1 died and T_3 was created externally
  state = terminalLayoutReducer(state, {
    type: 'reconcile',
    runtimeId: R_A,
    sessionId: S_1,
    liveTerminalIds: [T_2, T_3],
  });
  assert.equal(state.sessions[S_1]?.activeTerminalId, T_2);
  assert.deepEqual(
    state.sessions[S_1]?.groups.map((g) => g.terminalIds),
    [[T_2], [T_3]],
  );

  // Runtime switch clears sessions and ignores stale runtime actions
  const switched = terminalLayoutReducer(state, { type: 'runtime', runtimeId: R_B });
  assert.deepEqual(switched, { runtimeId: R_B, sessions: {} });
  assert.equal(
    terminalLayoutReducer(switched, {
      type: 'select',
      runtimeId: R_A,
      sessionId: S_1,
      terminalId: T_2,
    }),
    switched,
  );
});

test('migrateLegacyTerminalSelection upgrades v1 selection map and getAdjacentTerminalPaneId cycles panes', () => {
  const migrated = migrateLegacyTerminalSelection({
    runtimeId: R_A,
    sessions: { [S_1]: T_1, [S_2]: T_2 },
  });
  assert.equal(migrated.runtimeId, R_A);
  assert.equal(migrated.sessions[S_1]?.activeTerminalId, T_1);
  assert.deepEqual(migrated.sessions[S_1]?.groups[0]?.terminalIds, [T_1]);
  assert.equal(migrated.sessions[S_2]?.activeTerminalId, T_2);

  const group = {
    id: 'g1',
    orientation: 'horizontal' as const,
    terminalIds: [T_1, T_2, T_3],
    root: {
      type: 'branch' as const,
      id: 'b1',
      orientation: 'horizontal' as const,
      children: [
        { type: 'leaf' as const, terminalId: T_1 },
        { type: 'leaf' as const, terminalId: T_2 },
        { type: 'leaf' as const, terminalId: T_3 },
      ],
    },
  };
  assert.equal(getAdjacentTerminalPaneId(group, T_1, 'next'), T_2);
  assert.equal(getAdjacentTerminalPaneId(group, T_3, 'next'), T_1);
  assert.equal(getAdjacentTerminalPaneId(group, T_1, 'prev'), T_3);
  assert.equal(getAdjacentTerminalPaneId(group, T_2, 'prev'), T_1);
});

test('terminalLayoutReducer reconciles duplicate liveTerminalIds safely and preserves group orientation on multi-pane splits', () => {
  let state: TerminalLayoutState = { runtimeId: R_A, sessions: {} };
  state = terminalLayoutReducer(state, {
    type: 'select',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_1,
  });
  state = terminalLayoutReducer(state, {
    type: 'split',
    runtimeId: R_A,
    sessionId: S_1,
    anchorTerminalId: T_1,
    newTerminalId: T_2,
    orientation: 'horizontal',
  });
  // Splitting a multi-pane horizontal group preserves existing group orientation
  state = terminalLayoutReducer(state, {
    type: 'split',
    runtimeId: R_A,
    sessionId: S_1,
    anchorTerminalId: T_2,
    newTerminalId: T_3,
    orientation: 'vertical',
  });
  assert.equal(findActiveTerminalGroup(state.sessions[S_1])?.orientation, 'horizontal');
  assert.deepEqual(findActiveTerminalGroup(state.sessions[S_1])?.terminalIds, [T_1, T_2, T_3]);

  // Duplicate liveTerminalIds are deduplicated cleanly
  state = terminalLayoutReducer(state, {
    type: 'reconcile',
    runtimeId: R_A,
    sessionId: S_1,
    liveTerminalIds: [T_1, T_1, T_2, T_4, T_4],
  });
  const allIds = state.sessions[S_1]?.groups.flatMap((g) => g.terminalIds) ?? [];
  assert.deepEqual(allIds, [T_1, T_2, T_4]);
});

import { flattenTerminalSplitNode } from './terminal-ui-state';

test('terminalLayoutReducer merges split target even if reconcile already added newTerminalId as a standalone group (race condition regression)', () => {
  let state: TerminalLayoutState = { runtimeId: R_A, sessions: {} };
  state = terminalLayoutReducer(state, {
    type: 'select',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_1,
  });

  // Simulate useCreateTerminal.onSuccess -> reconcile running BEFORE splitTerminalLayout
  state = terminalLayoutReducer(state, {
    type: 'reconcile',
    runtimeId: R_A,
    sessionId: S_1,
    liveTerminalIds: [T_1, T_2],
  });
  assert.equal(state.sessions[S_1]?.groups.length, 2);

  // Now splitTerminalLayout('vertical') arrives for T_2 anchored at T_1
  state = terminalLayoutReducer(state, {
    type: 'split',
    runtimeId: R_A,
    sessionId: S_1,
    anchorTerminalId: T_1,
    newTerminalId: T_2,
    orientation: 'vertical',
  });

  // Must collapse the temporary standalone group and split T_1 & T_2 vertically in one group
  assert.equal(state.sessions[S_1]?.groups.length, 1);
  const activeGroup = findActiveTerminalGroup(state.sessions[S_1]);
  assert.ok(activeGroup);
  assert.equal(activeGroup.root.type, 'branch');
  assert.equal(activeGroup.root.orientation, 'vertical');
  assert.deepEqual(flattenTerminalSplitNode(activeGroup.root), [T_1, T_2]);
  assert.equal(state.sessions[S_1]?.activeTerminalId, T_2);
});

test('terminalLayoutReducer supports mixed nested horizontal and vertical splits and collapses branches cleanly on close', () => {
  let state: TerminalLayoutState = { runtimeId: R_A, sessions: {} };
  state = terminalLayoutReducer(state, {
    type: 'select',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_1,
  });
  // Split T_1 right (horizontal) -> [T_1 | T_2]
  state = terminalLayoutReducer(state, {
    type: 'split',
    runtimeId: R_A,
    sessionId: S_1,
    anchorTerminalId: T_1,
    newTerminalId: T_2,
    orientation: 'horizontal',
  });
  // Now split T_2 down (vertical) -> [T_1 | (T_2 / T_3)]
  state = terminalLayoutReducer(state, {
    type: 'split',
    runtimeId: R_A,
    sessionId: S_1,
    anchorTerminalId: T_2,
    newTerminalId: T_3,
    orientation: 'vertical',
  });

  const activeGroup = findActiveTerminalGroup(state.sessions[S_1]);
  assert.ok(activeGroup);
  assert.equal(activeGroup.root.type, 'branch');
  assert.equal(activeGroup.root.orientation, 'horizontal');
  assert.equal(activeGroup.root.children.length, 2);
  const rightChild = activeGroup.root.children[1];
  assert.ok(rightChild && rightChild.type === 'branch');
  assert.equal(rightChild.orientation, 'vertical');
  assert.deepEqual(flattenTerminalSplitNode(rightChild), [T_2, T_3]);
  assert.deepEqual(flattenTerminalSplitNode(activeGroup.root), [T_1, T_2, T_3]);
  assert.equal(state.sessions[S_1]?.activeTerminalId, T_3);

  // Close T_3 -> right vertical branch collapses back to leaf T_2, leaving flat [T_1 | T_2]
  state = terminalLayoutReducer(state, {
    type: 'remove',
    runtimeId: R_A,
    sessionId: S_1,
    terminalId: T_3,
  });
  const afterClose = findActiveTerminalGroup(state.sessions[S_1]);
  assert.ok(afterClose);
  assert.equal(afterClose.root.type, 'branch');
  assert.equal(afterClose.root.orientation, 'horizontal');
  assert.deepEqual(flattenTerminalSplitNode(afterClose.root), [T_1, T_2]);
  assert.equal(state.sessions[S_1]?.activeTerminalId, T_2);
});
