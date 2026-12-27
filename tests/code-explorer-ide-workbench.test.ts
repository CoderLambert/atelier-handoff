/**
 * @file 测试 Code Explorer IDE 的多标签状态机、脏草稿防冲刷与文件树诊断聚合纯逻辑。
 * @implementation 覆盖标签打开/切换/关闭、refreshSeq 不覆盖未保存草稿、最大标签上限干净淘汰、单文件 SSE 增量合并与祖先目录错误/警告聚合。
 * @updated 2026-12-20T18:41:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { externalPluginManifestSchema } from '../shared/plugins/external-manifest.js';
import {
  executeOpenDiffDelegation,
  GIT_RELEASE_PILOT_OPEN_DIFF_COMMAND,
} from '../examples/plugins/code-explorer-ide/src/client/cross-plugin-diff.js';
import { ProjectScopedStore } from '../examples/plugins/code-explorer-ide/src/client/project-scoped-store.js';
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

test('Phase 2A manifest migrates code-explorer-ide to ide-sidebar/ide-main/ide-bottom-panel and removes GitInspectorSurface', () => {
  const pluginDir = resolve(process.cwd(), 'examples/plugins/code-explorer-ide');
  const raw = JSON.parse(readFileSync(join(pluginDir, 'atelier-plugin.json'), 'utf8')) as unknown;
  const manifest = externalPluginManifestSchema.parse(raw);

  const slots = manifest.contributes.slots ?? [];
  const surfaces = manifest.contributes.surfaces ?? [];

  // Parasitic sidebar-section and duplicate diff-viewer surface must be removed
  assert.equal(
    slots.some((slot) => slot.slot === 'sidebar-section'),
    false,
  );
  assert.equal(
    surfaces.some((surface) => surface.id === 'diff-viewer'),
    false,
  );
  assert.equal(existsSync(join(pluginDir, 'src/client/GitInspectorSurface.tsx')), false);

  // Surfaces declare ide-main hostGroup
  const codeViewer = surfaces.find((surface) => surface.id === 'code-viewer');
  assert.equal(codeViewer?.hostGroup, 'ide-main');
  assert.equal(codeViewer?.singleton, true);

  // Workbench slots declared with keepAlive and projectScoped
  const fileTree = slots.find((slot) => slot.slot === 'ide-sidebar' && slot.id === 'file-tree');
  const searchSlot = slots.find(
    (slot) => slot.slot === 'ide-sidebar' && slot.id === 'workspace-search',
  );
  const problemsSlot = slots.find(
    (slot) => slot.slot === 'ide-bottom-panel' && slot.id === 'problems',
  );
  assert.equal(fileTree?.keepAlive, true);
  assert.equal(fileTree?.projectScoped, true);
  assert.equal(searchSlot?.keepAlive, true);
  assert.equal(searchSlot?.projectScoped, true);
  assert.equal(problemsSlot?.keepAlive, true);
  assert.equal(problemsSlot?.projectScoped, true);

  // Zero direct plugin-to-plugin imports
  const clientDir = join(pluginDir, 'src/client');
  for (const file of readdirSync(clientDir)) {
    if (!file.endsWith('.ts') && !file.endsWith('.tsx')) continue;
    const content = readFileSync(join(clientDir, file), 'utf8');
    assert.equal(
      content.includes('git-release-pilot/') || content.includes('task-runner/'),
      false,
      `${file} must not directly import another plugin`,
    );
  }

  // Scoped CSS classes for Phase 2A slots exist
  const css = readdirSync(join(clientDir, 'styles'))
    .filter((f) => f.endsWith('.css'))
    .sort()
    .map((f) => readFileSync(join(clientDir, 'styles', f), 'utf8'))
    .join('\n');
  for (const cls of [
    '.ce-bottom-slot',
    '.ce-problems-drawer--embedded',
    '.ce-surface--sidebar-search',
    '.ce-search-controls',
    '.ce-search-group-path',
  ]) {
    assert.ok(css.includes(cls), `styles.css missing ${cls}`);
  }
});

test('executeOpenDiffDelegation delegates to git-release-pilot and degrades cleanly when unavailable or failing', async () => {
  const calls: Array<{ id: string; args: unknown }> = [];
  const toasts: Array<{ message: string; tone?: string }> = [];

  // Success path
  const okRes = await executeOpenDiffDelegation(
    async (id, args) => {
      calls.push({ id, args });
      return { ok: true, value: undefined };
    },
    (toast) => toasts.push(toast),
    'src/app.ts',
  );
  assert.deepEqual(okRes, { ok: true });
  assert.deepEqual(calls[0], {
    id: GIT_RELEASE_PILOT_OPEN_DIFF_COMMAND,
    args: { path: 'src/app.ts' },
  });
  assert.equal(toasts.length, 0);

  // Unavailable fallback
  const unavailRes = await executeOpenDiffDelegation(
    async () => ({ ok: false, reason: 'unavailable', message: 'Plugin disabled' }),
    (toast) => toasts.push(toast),
    '',
  );
  assert.deepEqual(unavailRes, { ok: false, reason: 'unavailable' });
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0]?.tone, 'info');

  // Missing executeCommand fallback
  const missingRes = await executeOpenDiffDelegation(undefined, (toast) => toasts.push(toast));
  assert.deepEqual(missingRes, { ok: false, reason: 'unavailable' });
  assert.equal(toasts.length, 2);

  // Error path
  const errRes = await executeOpenDiffDelegation(
    async () => {
      throw new Error('boom');
    },
    (toast) => toasts.push(toast),
    'src/app.ts',
  );
  assert.deepEqual(errRes, { ok: false, reason: 'error' });
  assert.equal(toasts.length, 3);
  assert.equal(toasts[2]?.tone, 'error');
});

test('ProjectScopedStore isolates state across projects and clears deterministically on deactivate', () => {
  const store = new ProjectScopedStore<{ readonly query: string; readonly count: number }>({
    query: '',
    count: 0,
  });
  const events: Array<{ scope: string; query: string }> = [];
  const unsub = store.subscribe((scope, next) => events.push({ scope, query: next.query }));

  store.update('proj-a', () => ({ query: 'foo', count: 3 }));
  store.update('proj-b', () => ({ query: 'bar', count: 1 }));

  assert.deepEqual(store.get('proj-a'), { query: 'foo', count: 3 });
  assert.deepEqual(store.get('proj-b'), { query: 'bar', count: 1 });
  assert.deepEqual(store.get('proj-c'), { query: '', count: 0 });
  assert.equal(events.length, 2);

  unsub();
  store.clear();
  assert.deepEqual(store.get('proj-a'), { query: '', count: 0 });

  // Regression guard: CodeViewerSurface must not wipe the target project's shared referencesState on project switch.
  const codeViewerSrc = readFileSync(
    resolve(process.cwd(), 'examples/plugins/code-explorer-ide/src/client/CodeViewerSurface.tsx'),
    'utf8',
  );
  assert.equal(codeViewerSrc.includes('setReferencesState(null)'), false);
});

test('code-explorer-ide bilingual polish: ProblemsDrawer, FileTreeSidebar, and BranchStatusBar use i18n keys', () => {
  const clientDir = resolve(process.cwd(), 'examples/plugins/code-explorer-ide/src/client');
  const i18nSrc = readdirSync(join(clientDir, 'i18n'))
    .filter((f) => f.endsWith('.ts'))
    .sort()
    .map((f) => readFileSync(join(clientDir, 'i18n', f), 'utf8'))
    .join('\n');
  const problemsSrc = readFileSync(join(clientDir, 'ProblemsDrawer.tsx'), 'utf8');
  const treeSrc = readFileSync(join(clientDir, 'FileTreeSidebar.tsx'), 'utf8');

  for (const key of [
    'status.noGitRepo',
    'problems.tabProblems',
    'problems.filterAll',
    'problems.filterErrors',
    'problems.filterWarnings',
    'problems.noProblemsInFilter',
    'problems.closePanel',
  ]) {
    assert.ok(i18nSrc.includes(`'${key}'`), `i18n.ts should define ${key}`);
  }
  assert.equal(
    problemsSrc.includes('No problems detected in this filter.'),
    false,
    'ProblemsDrawer should not hardcode English empty state',
  );
  assert.equal(
    treeSrc.includes('\n              Pinned\n'),
    false,
    'FileTreeSidebar should not hardcode English Pinned tab label',
  );
});
