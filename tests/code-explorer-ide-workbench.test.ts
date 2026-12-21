/**
 * @file 测试 Code Explorer IDE 的多标签状态机、脏草稿防冲刷与文件树诊断聚合纯逻辑。
 * @implementation 覆盖标签打开/切换/关闭、refreshSeq 不覆盖未保存草稿、最大标签上限干净淘汰、单文件 SSE 增量合并与祖先目录错误/警告聚合。
 * @updated 2026-12-20T18:41:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aggregateDiagnosticsByTreePath,
  mergeFileDiagnostics,
} from '../examples/plugins/code-explorer-ide/src/client/diagnostics-tree-counts.js';
import {
  closeCleanTabs,
  closeEditorTab,
  closeOtherTabs,
  computeTabDisambiguation,
  EMPTY_EDITOR_TABS_STATE,
  getEditorTab,
  markTabLoaded,
  markTabSaved,
  MAX_OPEN_EDITOR_TABS,
  openOrActivateTab,
  updateTabDraft,
} from '../examples/plugins/code-explorer-ide/src/client/editor-tabs-store.js';

test('editor-tabs-store preserves dirty drafts across tab switches, reloads, and reveal jumps', () => {
  let state = EMPTY_EDITOR_TABS_STATE;
  state = openOrActivateTab(state, 'src/a.ts');
  state = markTabLoaded(state, 'src/a.ts', 'const a = 1;\n', { mtimeMs: 1000, fileSize: 13 });
  state = updateTabDraft(state, 'src/a.ts', 'const a = 2;\n');

  assert.equal(getEditorTab(state, 'src/a.ts')?.isDirty, true);

  // Open second tab and switch back to dirty tab with a reveal jump
  state = openOrActivateTab(state, 'src/b.py', 10, 4);
  assert.equal(state.activePath, 'src/b.py');
  assert.equal(getEditorTab(state, 'src/b.py')?.revealLine, 10);

  state = openOrActivateTab(state, 'src/a.ts', 1, 7);
  const tabA = getEditorTab(state, 'src/a.ts');
  assert.equal(state.activePath, 'src/a.ts');
  assert.equal(tabA?.draftContent, 'const a = 2;\n');
  assert.equal(tabA?.isDirty, true);
  assert.equal(tabA?.revealLine, 1);
  assert.equal(tabA?.revealColumn, 7);

  // Non-forced markTabLoaded must NOT wipe dirty draft
  state = markTabLoaded(state, 'src/a.ts', 'const a = 999;\n', { mtimeMs: 2000 });
  assert.equal(getEditorTab(state, 'src/a.ts')?.draftContent, 'const a = 2;\n');
  assert.equal(getEditorTab(state, 'src/a.ts')?.isDirty, true);

  // markTabSaved clears dirty state and updates mtimeMs
  state = markTabSaved(state, 'src/a.ts', 'const a = 2;\n', { mtimeMs: 3000, fileSize: 13 });
  assert.equal(getEditorTab(state, 'src/a.ts')?.isDirty, false);
  assert.equal(getEditorTab(state, 'src/a.ts')?.mtimeMs, 3000);

  // Closing active tab selects neighbor
  state = closeEditorTab(state, 'src/a.ts');
  assert.equal(state.activePath, 'src/b.py');
  assert.equal(state.tabs.length, 1);
});

test('editor-tabs-store evicts oldest clean non-active tab when exceeding MAX_OPEN_EDITOR_TABS', () => {
  let state = EMPTY_EDITOR_TABS_STATE;
  state = openOrActivateTab(state, 'src/dirty.ts');
  state = markTabLoaded(state, 'src/dirty.ts', 'orig');
  state = updateTabDraft(state, 'src/dirty.ts', 'edited');

  for (let i = 0; i < MAX_OPEN_EDITOR_TABS; i += 1) {
    state = openOrActivateTab(state, `src/file-${i}.ts`);
  }

  assert.equal(state.tabs.length, MAX_OPEN_EDITOR_TABS);
  assert.ok(getEditorTab(state, 'src/dirty.ts'), 'dirty tab must not be evicted');
  assert.equal(getEditorTab(state, 'src/file-0.ts'), undefined, 'oldest clean tab evicted');
});

test('diagnostics-tree-counts merges per-file updates and aggregates errors/warnings to ancestor directories', () => {
  const initial = [
    {
      path: 'apps/web/src/App.tsx',
      line: 5,
      column: 1,
      endLine: 5,
      endColumn: 10,
      severity: 'error' as const,
      message: 'Type error',
    },
    {
      path: 'apps/web/src/utils.ts',
      line: 2,
      column: 1,
      endLine: 2,
      endColumn: 8,
      severity: 'warning' as const,
      message: 'Unused var',
    },
    {
      path: 'apps/web/src/info.ts',
      line: 1,
      column: 1,
      endLine: 1,
      endColumn: 2,
      severity: 'info' as const,
      message: 'Hint only',
    },
  ];

  const summary = aggregateDiagnosticsByTreePath(initial);
  assert.equal(summary.totalErrors, 1);
  assert.equal(summary.totalWarnings, 1);
  assert.deepEqual(summary.byFile.get('apps/web/src/App.tsx'), { errors: 1, warnings: 0 });
  assert.deepEqual(summary.byDir.get('apps/web/src'), { errors: 1, warnings: 1 });
  assert.deepEqual(summary.byDir.get('apps/web'), { errors: 1, warnings: 1 });
  assert.deepEqual(summary.byDir.get('apps'), { errors: 1, warnings: 1 });

  // Single-file SSE replacement clears App.tsx without touching utils.ts
  const merged = mergeFileDiagnostics(initial, 'apps/web/src/App.tsx', []);
  const after = aggregateDiagnosticsByTreePath(merged);
  assert.equal(after.totalErrors, 0);
  assert.equal(after.totalWarnings, 1);
  assert.equal(after.byFile.get('apps/web/src/App.tsx'), undefined);
  assert.deepEqual(after.byDir.get('apps'), { errors: 0, warnings: 1 });
});

test('editor-tabs-store closeOtherTabs and closeCleanTabs preserve dirty drafts', () => {
  let state = EMPTY_EDITOR_TABS_STATE;
  state = openOrActivateTab(state, 'src/a.ts');
  state = markTabLoaded(state, 'src/a.ts', 'a');
  state = openOrActivateTab(state, 'src/dirty.ts');
  state = markTabLoaded(state, 'src/dirty.ts', 'orig');
  state = updateTabDraft(state, 'src/dirty.ts', 'edited');
  state = openOrActivateTab(state, 'src/c.ts');
  state = markTabLoaded(state, 'src/c.ts', 'c');

  // closeOtherTabs keeps keepPath ('src/c.ts') and any dirty tab ('src/dirty.ts')
  const afterOthers = closeOtherTabs(state, 'src/c.ts');
  assert.deepEqual(
    afterOthers.tabs.map((t) => t.path),
    ['src/dirty.ts', 'src/c.ts'],
  );
  assert.equal(afterOthers.activePath, 'src/c.ts');

  // closeCleanTabs closes all clean tabs and keeps only dirty tabs
  const afterClean = closeCleanTabs(state);
  assert.deepEqual(
    afterClean.tabs.map((t) => t.path),
    ['src/dirty.ts'],
  );
  assert.equal(afterClean.activePath, 'src/dirty.ts');
});

test('computeTabDisambiguation computes shortest unique parent directory only for duplicate basenames', () => {
  const hints = computeTabDisambiguation([
    'frontend/src/client/index.tsx',
    'frontend/src/sidebar/index.tsx',
    'packages/sdk/src/types/index.d.ts',
    'packages/host/src/types/index.d.ts',
    'README.md',
  ]);

  assert.equal(hints.get('README.md'), undefined);
  assert.equal(hints.get('frontend/src/client/index.tsx'), 'client');
  assert.equal(hints.get('frontend/src/sidebar/index.tsx'), 'sidebar');
  assert.equal(hints.get('packages/sdk/src/types/index.d.ts'), 'sdk/src/types');
  assert.equal(hints.get('packages/host/src/types/index.d.ts'), 'host/src/types');
});
