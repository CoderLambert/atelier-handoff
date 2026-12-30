/**
 * @file 编辑器位置导航历史纯状态模块与项目隔离 Store 单元测试。
 * @implementation 覆盖 projectId 隔离、50 条上限淘汰、同文件 <= 3 行合并去重、前进/后退防反向污染、已删除路径裁剪与重命名迁移。
 * @updated 2026-12-23T02:30:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createEditorNavigationHistoryStore,
  EMPTY_NAVIGATION_HISTORY,
  MAX_NAVIGATION_HISTORY_ENTRIES,
  navigateBack,
  navigateForward,
  peekBackTarget,
  peekForwardTarget,
  pruneNavigationPath,
  recordNavigationOrigin,
  remapNavigationPath,
  rollbackNavigationOrigin,
  SAME_FILE_MERGE_LINE_THRESHOLD,
} from '../editor-navigation-history';

test('recordNavigationOrigin pushes origin, clears forwardStack, and merges same-file <= 3 lines', () => {
  assert.equal(MAX_NAVIGATION_HISTORY_ENTRIES, 50);
  assert.equal(SAME_FILE_MERGE_LINE_THRESHOLD, 3);

  let state = EMPTY_NAVIGATION_HISTORY;
  state = recordNavigationOrigin(
    state,
    { path: 'src/a.ts', line: 10, column: 2 },
    { path: 'src/b.ts', line: 1, column: 1 },
  );
  assert.deepEqual(state.backStack, [{ path: 'src/a.ts', line: 10, column: 2 }]);
  assert.deepEqual(state.forwardStack, []);

  // Same file within <= 3 lines merges into top entry instead of pushing a duplicate.
  state = recordNavigationOrigin(
    state,
    { path: 'src/a.ts', line: 13, column: 5 },
    { path: 'src/b.ts', line: 20, column: 1 },
  );
  assert.deepEqual(state.backStack, [{ path: 'src/a.ts', line: 13, column: 5 }]);

  // Same file > 3 lines pushes a distinct entry.
  state = recordNavigationOrigin(
    state,
    { path: 'src/a.ts', line: 17, column: 1 },
    { path: 'src/c.ts', line: 1, column: 1 },
  );
  assert.equal(state.backStack.length, 2);
  assert.deepEqual(state.backStack[1], { path: 'src/a.ts', line: 17, column: 1 });

  // Jumping within <= 3 lines in the same file is ignored.
  const unchanged = recordNavigationOrigin(
    state,
    { path: 'src/c.ts', line: 10, column: 1 },
    { path: 'src/c.ts', line: 12, column: 4 },
  );
  assert.equal(unchanged, state);
});

test('recordNavigationOrigin enforces 50-entry cap by evicting oldest entries', () => {
  let state = EMPTY_NAVIGATION_HISTORY;
  for (let i = 1; i <= 65; i += 1) {
    state = recordNavigationOrigin(
      state,
      { path: 'src/big.ts', line: i * 10, column: 1 },
      { path: 'src/other.ts', line: 1, column: 1 },
    );
  }
  assert.equal(state.backStack.length, 50);
  assert.equal(state.backStack[0]?.line, 160);
  assert.equal(state.backStack[49]?.line, 650);
});

test('navigateBack and navigateForward move entries cleanly without polluting opposite stack', () => {
  let state = EMPTY_NAVIGATION_HISTORY;
  state = recordNavigationOrigin(
    state,
    { path: 'src/a.ts', line: 10, column: 3 },
    { path: 'src/b.ts', line: 40, column: 2 },
  );
  state = recordNavigationOrigin(
    state,
    { path: 'src/b.ts', line: 40, column: 2 },
    { path: 'src/c.ts', line: 90, column: 7 },
  );

  // Back from c.ts:90 -> b.ts:40
  const back1 = navigateBack(state, { path: 'src/c.ts', line: 90, column: 7 });
  assert.deepEqual(back1.target, { path: 'src/b.ts', line: 40, column: 2 });
  assert.deepEqual(back1.state.backStack, [{ path: 'src/a.ts', line: 10, column: 3 }]);
  assert.deepEqual(back1.state.forwardStack, [{ path: 'src/c.ts', line: 90, column: 7 }]);

  // Back from b.ts:40 -> a.ts:10
  const back2 = navigateBack(back1.state, { path: 'src/b.ts', line: 40, column: 2 });
  assert.deepEqual(back2.target, { path: 'src/a.ts', line: 10, column: 3 });
  assert.deepEqual(back2.state.backStack, []);
  assert.equal(back2.state.forwardStack.length, 2);

  // Back on empty stack is a no-op
  const backEmpty = navigateBack(back2.state, { path: 'src/a.ts', line: 10, column: 3 });
  assert.equal(backEmpty.target, null);
  assert.equal(backEmpty.state, back2.state);

  // Forward from a.ts:10 -> b.ts:40
  const fwd1 = navigateForward(back2.state, { path: 'src/a.ts', line: 10, column: 3 });
  assert.deepEqual(fwd1.target, { path: 'src/b.ts', line: 40, column: 2 });
  assert.deepEqual(peekBackTarget(fwd1.state), { path: 'src/a.ts', line: 10, column: 3 });
  assert.deepEqual(peekForwardTarget(fwd1.state), { path: 'src/c.ts', line: 90, column: 7 });

  // New jump clears forwardStack
  const diverged = recordNavigationOrigin(
    fwd1.state,
    { path: 'src/b.ts', line: 40, column: 2 },
    { path: 'src/d.ts', line: 5, column: 1 },
  );
  assert.deepEqual(diverged.forwardStack, []);
});

test('pruneNavigationPath removes deleted files and remapNavigationPath updates renamed files', () => {
  let state = EMPTY_NAVIGATION_HISTORY;
  state = recordNavigationOrigin(state, { path: 'src/keep.ts', line: 10, column: 1 });
  state = recordNavigationOrigin(state, { path: 'src/deleted.ts', line: 20, column: 1 });
  state = recordNavigationOrigin(state, { path: 'src/dir/old.ts', line: 30, column: 1 });
  const stepped = navigateBack(state, { path: 'src/deleted.ts', line: 80, column: 2 });

  const pruned = pruneNavigationPath(stepped.state, 'src/deleted.ts');
  assert.deepEqual(pruned.backStack, [{ path: 'src/keep.ts', line: 10, column: 1 }]);
  assert.deepEqual(pruned.forwardStack, []);

  const renamed = remapNavigationPath(stepped.state, 'src/dir', 'src/renamed-dir');
  assert.equal(
    renamed.backStack.some((e) => e.path === 'src/dir/old.ts'),
    false,
  );

  const renamed2 = remapNavigationPath(state, 'src/dir/old.ts', 'src/dir/new.ts');
  assert.equal(renamed2.backStack[2]?.path, 'src/dir/new.ts');
});

test('EditorNavigationHistoryStore isolates projects and suppresses recording while navigating history', () => {
  const store = createEditorNavigationHistoryStore();
  let notifications = 0;
  const unsub = store.subscribe(() => {
    notifications += 1;
  });

  store.recordOrigin(
    'proj-1',
    { path: 'src/a.ts', line: 10, column: 1 },
    { path: 'src/b.ts', line: 50, column: 1 },
  );
  store.recordOrigin(
    'proj-2',
    { path: 'lib/x.py', line: 5, column: 2 },
    { path: 'lib/y.py', line: 15, column: 1 },
  );

  assert.deepEqual(store.peekBack('proj-1'), { path: 'src/a.ts', line: 10, column: 1 });
  assert.deepEqual(store.peekBack('proj-2'), { path: 'lib/x.py', line: 5, column: 2 });
  assert.equal(store.peekBack(null), null);

  // While applying a history navigation, recordOrigin must NOT pollute the stack.
  const target = store.goBack('proj-1', { path: 'src/b.ts', line: 50, column: 1 });
  assert.deepEqual(target, { path: 'src/a.ts', line: 10, column: 1 });

  store.runWithoutRecording(() => {
    assert.equal(store.isRecordingSuppressed(), true);
    store.recordOrigin(
      'proj-1',
      { path: 'src/b.ts', line: 50, column: 1 },
      { path: 'src/a.ts', line: 10, column: 1 },
    );
  });
  assert.equal(store.isRecordingSuppressed(), false);
  assert.deepEqual(store.getState('proj-1').backStack, []);
  assert.deepEqual(store.getState('proj-1').forwardStack, [
    { path: 'src/b.ts', line: 50, column: 1 },
  ]);
  assert.ok(notifications >= 3);

  unsub();
});

test('rollbackNavigationOrigin drops self-entry from opposite stack when deleted-file auto-skip falls back to origin', () => {
  const store = createEditorNavigationHistoryStore();
  // User was on deleted.ts:10, jumped to B.ts:20
  store.recordOrigin('proj-1', { path: 'src/deleted.ts', line: 10, column: 1 });
  // Back pops deleted.ts and pushes B.ts onto forwardStack
  const popped = store.goBack('proj-1', { path: 'src/B.ts', line: 20, column: 1 });
  assert.equal(popped?.path, 'src/deleted.ts');
  assert.equal(store.getState('proj-1').forwardStack.length, 1);

  // deleted.ts turns out to be deleted -> prune & next goBack returns null -> rollback B.ts
  store.prunePath('proj-1', 'src/deleted.ts');
  const next = store.goBack('proj-1', null);
  assert.equal(next, null);

  store.rollbackOrigin('proj-1', 'back', 'src/B.ts');
  const state = store.getState('proj-1');
  assert.equal(state.backStack.length, 0);
  assert.equal(state.forwardStack.length, 0);

  // Pure function check for forward direction too
  const pureAfter = rollbackNavigationOrigin(
    {
      backStack: [{ path: 'src/A.ts', line: 5, column: 1 }],
      forwardStack: [],
    },
    'forward',
    'src/A.ts',
  );
  assert.equal(pureAfter.backStack.length, 0);
});
