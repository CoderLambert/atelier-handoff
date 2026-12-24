/**
 * @file 验证 Code Explorer IDE 递归分屏编辑器组与共享文件缓冲区的纯状态机行为。
 * @implementation 覆盖水平/垂直分屏、嵌套分屏、空组自动折叠、共享缓冲区跨屏同步、标签拖拽跨组迁移、重命名/删除联动与 v1 旧持久化格式迁移。
 * @updated 2026-12-23T20:16:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  closeGroup,
  closePathsByPrefixAcrossGroups,
  closeTabInGroup,
  createEmptyEditorGroupsState,
  findGroupLeaf,
  focusAdjacentGroup,
  focusGroup,
  getActiveGroup,
  hydrateEditorGroups,
  isSplitLayout,
  listGroupLeaves,
  markBufferLoaded,
  markBufferSaved,
  moveTabBetweenGroups,
  openFileInGroup,
  parsePersistedEditorGroups,
  renamePathAcrossGroups,
  resizeBranch,
  serializeEditorGroups,
  splitGroup,
  updateBufferDraft,
} from './editor-groups-store';

test('splitGroup creates horizontal and nested vertical branches and focuses new group', () => {
  let state = createEmptyEditorGroupsState();
  state = openFileInGroup(state, 'src/a.ts');
  state = openFileInGroup(state, 'src/b.ts');
  assert.equal(isSplitLayout(state), false);

  // Split active group horizontally (left/right)
  const firstGroupId = state.activeGroupId;
  state = splitGroup(state, firstGroupId, 'horizontal');
  assert.equal(isSplitLayout(state), true);
  assert.equal(state.root.kind, 'branch');
  assert.equal(state.root.orientation, 'horizontal');
  assert.equal(state.root.children.length, 2);
  assert.deepEqual(state.root.sizes, [50, 50]);

  const rightGroupId = state.activeGroupId;
  assert.notEqual(rightGroupId, firstGroupId);
  assert.deepEqual(getActiveGroup(state).tabs, ['src/b.ts']);
  assert.equal(getActiveGroup(state).activePath, 'src/b.ts');

  // Split right group vertically (top/bottom) -> creates nested vertical branch
  state = splitGroup(state, rightGroupId, 'vertical', 'src/c.ts');
  const leaves = listGroupLeaves(state.root);
  assert.equal(leaves.length, 3);
  assert.equal(state.root.kind, 'branch');
  assert.equal(state.root.orientation, 'horizontal');
  const rightBranch = state.root.children[1];
  assert.equal(rightBranch?.kind, 'branch');
  if (rightBranch?.kind === 'branch') {
    assert.equal(rightBranch.orientation, 'vertical');
    assert.equal(rightBranch.children.length, 2);
  }
  assert.equal(getActiveGroup(state).activePath, 'src/c.ts');
});

test('splitGroup with same orientation appends sibling and splits source weight 50/50', () => {
  let state = createEmptyEditorGroupsState();
  state = openFileInGroup(state, 'src/a.ts');
  const g1 = state.activeGroupId;
  state = splitGroup(state, g1, 'horizontal', 'src/b.ts');
  const g2 = state.activeGroupId;
  state = splitGroup(state, g2, 'horizontal', 'src/c.ts');

  assert.equal(state.root.kind, 'branch');
  if (state.root.kind === 'branch') {
    assert.equal(state.root.orientation, 'horizontal');
    assert.equal(state.root.children.length, 3);
    assert.deepEqual(state.root.sizes, [50, 25, 25]);
  }
});

test('closing last tab in a split group auto-collapses the empty group and preserves shared buffers', () => {
  let state = createEmptyEditorGroupsState();
  state = openFileInGroup(state, 'src/shared.ts');
  state = markBufferLoaded(state, 'src/shared.ts', 'const x = 1;\n');
  state = updateBufferDraft(state, 'src/shared.ts', 'const x = 2;\n');

  const g1 = state.activeGroupId;
  state = splitGroup(state, g1, 'horizontal');
  const g2 = state.activeGroupId;

  // Both groups share the exact same dirty buffer
  assert.equal(state.buffers['src/shared.ts']?.isDirty, true);
  assert.equal(state.buffers['src/shared.ts']?.draftContent, 'const x = 2;\n');

  // Closing src/shared.ts in g2 collapses g2, returns to single leaf g1, and keeps buffer intact
  state = closeTabInGroup(state, g2, 'src/shared.ts');
  assert.equal(isSplitLayout(state), false);
  assert.equal(state.root.kind, 'leaf');
  assert.equal(state.activeGroupId, g1);
  assert.equal(state.buffers['src/shared.ts']?.draftContent, 'const x = 2;\n');
  assert.equal(state.buffers['src/shared.ts']?.isDirty, true);

  // Saving marks the shared buffer clean
  state = markBufferSaved(state, 'src/shared.ts', 'const x = 2;\n');
  assert.equal(state.buffers['src/shared.ts']?.isDirty, false);
});

test('moveTabBetweenGroups moves tab across groups, reorders within same group, and collapses emptied source', () => {
  let state = createEmptyEditorGroupsState();
  state = openFileInGroup(state, 'src/a.ts');
  state = openFileInGroup(state, 'src/b.ts');
  const g1 = state.activeGroupId;
  state = splitGroup(state, g1, 'horizontal', 'src/c.ts');
  const g2 = state.activeGroupId;

  // Move src/a.ts from g1 to g2 at index 0
  state = moveTabBetweenGroups(state, g1, g2, 'src/a.ts', 0);
  assert.deepEqual(findGroupLeaf(state.root, g1)?.tabs, ['src/b.ts']);
  assert.deepEqual(findGroupLeaf(state.root, g2)?.tabs, ['src/a.ts', 'src/c.ts']);
  assert.equal(state.activeGroupId, g2);
  assert.equal(findGroupLeaf(state.root, g2)?.activePath, 'src/a.ts');

  // Reorder backward within g2
  state = moveTabBetweenGroups(state, g2, g2, 'src/c.ts', 0);
  assert.deepEqual(findGroupLeaf(state.root, g2)?.tabs, ['src/c.ts', 'src/a.ts']);

  // Reorder forward within g2 (dragging index 0 before index 2 places it right before index 2)
  state = openFileInGroup(state, 'src/d.ts', { groupId: g2 });
  assert.deepEqual(findGroupLeaf(state.root, g2)?.tabs, ['src/c.ts', 'src/a.ts', 'src/d.ts']);
  state = moveTabBetweenGroups(state, g2, g2, 'src/c.ts', 2);
  assert.deepEqual(findGroupLeaf(state.root, g2)?.tabs, ['src/a.ts', 'src/c.ts', 'src/d.ts']);
  state = closeTabInGroup(state, g2, 'src/d.ts');
  state = moveTabBetweenGroups(state, g2, g2, 'src/c.ts', 0);

  // Move last remaining tab src/b.ts out of g1 -> collapses g1
  state = moveTabBetweenGroups(state, g1, g2, 'src/b.ts');
  assert.equal(isSplitLayout(state), false);
  assert.equal(state.activeGroupId, g2);
  assert.deepEqual(getActiveGroup(state).tabs, ['src/c.ts', 'src/a.ts', 'src/b.ts']);
});

test('resizeBranch clamps & normalizes weights and focusAdjacentGroup cycles leaves', () => {
  let state = createEmptyEditorGroupsState();
  state = openFileInGroup(state, 'src/a.ts');
  const g1 = state.activeGroupId;
  state = splitGroup(state, g1, 'horizontal', 'src/b.ts');
  const g2 = state.activeGroupId;

  assert.equal(state.root.kind, 'branch');
  if (state.root.kind === 'branch') {
    state = resizeBranch(state, state.root.id, [70, 30]);
    assert.equal(state.root.kind, 'branch');
    assert.deepEqual(state.root.sizes, [70, 30]);
  }

  state = focusGroup(state, g1);
  assert.equal(state.activeGroupId, g1);
  state = focusAdjacentGroup(state, 'next');
  assert.equal(state.activeGroupId, g2);
  state = focusAdjacentGroup(state, 'prev');
  assert.equal(state.activeGroupId, g1);

  state = closeGroup(state, g1);
  assert.equal(isSplitLayout(state), false);
  assert.equal(state.activeGroupId, g2);
});

test('renamePathAcrossGroups and closePathsByPrefixAcrossGroups keep all split panes consistent', () => {
  let state = createEmptyEditorGroupsState();
  state = openFileInGroup(state, 'src/dir/a.ts');
  state = markBufferLoaded(state, 'src/dir/a.ts', 'export const a = 1;');
  const g1 = state.activeGroupId;
  state = splitGroup(state, g1, 'horizontal', 'src/dir/b.ts');
  state = openFileInGroup(state, 'src/other.ts');

  state = renamePathAcrossGroups(state, 'src/dir', 'src/renamed');
  assert.deepEqual(findGroupLeaf(state.root, g1)?.tabs, ['src/renamed/a.ts']);
  assert.equal(state.buffers['src/renamed/a.ts']?.savedContent, 'export const a = 1;');
  assert.equal(state.buffers['src/dir/a.ts'], undefined);

  state = closePathsByPrefixAcrossGroups(state, 'src/renamed');
  assert.equal(isSplitLayout(state), false);
  assert.deepEqual(getActiveGroup(state).tabs, ['src/other.ts']);
});

test('persistence round-trips v2 split tree and migrates legacy v1 { paths, activePath }', () => {
  // Legacy v1 migration
  const migrated = parsePersistedEditorGroups({
    paths: ['src/index.ts', '@external/tmp.ts', 'src/app.ts'],
    activePath: 'src/app.ts',
  });
  assert.ok(migrated);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.root.kind, 'leaf');
  if (migrated.root.kind === 'leaf') {
    assert.deepEqual(migrated.root.tabs, ['src/index.ts', 'src/app.ts']);
    assert.equal(migrated.root.activePath, 'src/app.ts');
  }

  // Round-trip v2 split tree
  let state = createEmptyEditorGroupsState();
  state = openFileInGroup(state, 'src/a.ts');
  state = splitGroup(state, state.activeGroupId, 'vertical', 'src/b.ts');
  const serialized = serializeEditorGroups(state);
  const parsed = parsePersistedEditorGroups(serialized);
  assert.ok(parsed);
  const hydrated = hydrateEditorGroups(createEmptyEditorGroupsState(), parsed);
  assert.equal(isSplitLayout(hydrated), true);
  assert.equal(listGroupLeaves(hydrated.root).length, 2);
  assert.equal(getActiveGroup(hydrated).activePath, 'src/b.ts');
});
