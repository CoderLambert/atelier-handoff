/**
 * @file 验证文件树多选、拖拽校验、双文件 Unified Diff 对比、AI/终端快捷命令及标签栏右侧关闭纯逻辑。
 * @implementation 零 DOM 纯函数单元测试，先红后绿覆盖多选范围/反选、祖先去重、拖拽非法落点拦截、LCS diff 生成与标签右侧批量关闭。
 * @updated 2026-12-22T20:06:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  closeTabsToRight,
  openOrActivateTab,
  updateTabDraft,
  EMPTY_EDITOR_TABS_STATE,
} from './editor-tabs-store';
import {
  buildBatchChatPrompt,
  buildBatchChatPromptInstruction,
  buildRunTestCommand,
  buildUnifiedFileDiff,
  canDropTreeNodes,
  filterMinimalBatchTargets,
  isTestFilePath,
  resolveDropDestinationDir,
  resolveTreeSelection,
} from './file-tree-enhancements';

test('resolveTreeSelection handles single click, multi toggle, and shift range selection', () => {
  const visible = ['src', 'src/a.ts', 'src/b.ts', 'src/c.ts', 'README.md'];

  const s1 = resolveTreeSelection(new Set(), null, visible, 'src/a.ts', {
    multi: false,
    range: false,
  });
  assert.deepEqual([...s1.selected], ['src/a.ts']);
  assert.equal(s1.anchor, 'src/a.ts');

  const s2 = resolveTreeSelection(s1.selected, s1.anchor, visible, 'README.md', {
    multi: true,
    range: false,
  });
  assert.deepEqual([...s2.selected], ['src/a.ts', 'README.md']);
  assert.equal(s2.anchor, 'README.md');

  // Toggle off an already-selected item with Cmd/Ctrl
  const s3 = resolveTreeSelection(s2.selected, s2.anchor, visible, 'src/a.ts', {
    multi: true,
    range: false,
  });
  assert.deepEqual([...s3.selected], ['README.md']);

  // Shift range from anchor src/a.ts to src/c.ts
  const s4 = resolveTreeSelection(new Set(['src/a.ts']), 'src/a.ts', visible, 'src/c.ts', {
    multi: false,
    range: true,
  });
  assert.deepEqual([...s4.selected], ['src/a.ts', 'src/b.ts', 'src/c.ts']);
  assert.equal(s4.anchor, 'src/a.ts');
});

test('filterMinimalBatchTargets removes descendants when ancestor directory is selected', () => {
  assert.deepEqual(
    filterMinimalBatchTargets([
      'src/a.ts',
      'src',
      'src/nested/b.ts',
      'src-other/c.ts',
      'README.md',
    ]),
    ['src', 'src-other/c.ts', 'README.md'],
  );
});

test('canDropTreeNodes and resolveDropDestinationDir block invalid drops', () => {
  assert.equal(resolveDropDestinationDir('src/components', true), 'src/components');
  assert.equal(resolveDropDestinationDir('src/components/Button.tsx', false), 'src/components');
  assert.equal(resolveDropDestinationDir('README.md', false), '');

  // Valid move into another folder
  assert.equal(canDropTreeNodes(['src/a.ts'], 'docs'), true);
  // Same parent directory no-op
  assert.equal(canDropTreeNodes(['src/a.ts'], 'src'), false);
  // Drop folder into itself or descendant
  assert.equal(canDropTreeNodes(['src'], 'src'), false);
  assert.equal(canDropTreeNodes(['src'], 'src/nested'), false);
  // Mixed batch where at least one item moves validly and none is ancestor
  assert.equal(canDropTreeNodes(['src/a.ts', 'docs/b.ts'], 'docs'), true);
  // Empty selection
  assert.equal(canDropTreeNodes([], 'docs'), false);
});

test('buildUnifiedFileDiff produces valid unified diff and counts additions/deletions', () => {
  const identical = buildUnifiedFileDiff('a.ts', 'line1\nline2\n', 'b.ts', 'line1\nline2\n');
  assert.equal(identical.identical, true);
  assert.equal(identical.additions, 0);
  assert.equal(identical.deletions, 0);
  assert.equal(identical.diff, '');

  const changed = buildUnifiedFileDiff(
    'src/old.ts',
    'const a = 1;\nconst b = 2;\nconst c = 3;\n',
    'src/new.ts',
    'const a = 1;\nconst b = 20;\nconst c = 3;\nconst d = 4;\n',
  );
  assert.equal(changed.identical, false);
  assert.equal(changed.additions, 2);
  assert.equal(changed.deletions, 1);
  assert.match(changed.diff, /^--- a\/src\/old\.ts\n\+\+\+ b\/src\/new\.ts/u);
  assert.match(changed.diff, /-const b = 2;/u);
  assert.match(changed.diff, /\+const b = 20;/u);
  assert.match(changed.diff, /\+const d = 4;/u);
});

test('isTestFilePath and buildRunTestCommand recognize test files and quote paths safely', () => {
  assert.equal(isTestFilePath('src/app.test.ts'), true);
  assert.equal(isTestFilePath('src/app.spec.tsx'), true);
  assert.equal(isTestFilePath('pkg/service_test.go'), true);
  assert.equal(isTestFilePath('tests/test_auth.py'), true);
  assert.equal(isTestFilePath('src/app.ts'), false);

  assert.equal(
    buildRunTestCommand('tests/plugin-fs-reveal.test.ts'),
    "npx tsx --test 'tests/plugin-fs-reveal.test.ts'",
  );
  assert.equal(
    buildRunTestCommand('examples/plugins/code-explorer-ide/src/client/foo.test.ts'),
    "npm run test:frontend -- 'examples/plugins/code-explorer-ide/src/client/foo.test.ts'",
  );
  assert.equal(buildRunTestCommand('tests/test_auth.py'), "pytest 'tests/test_auth.py'");
  assert.equal(buildRunTestCommand('pkg/auth/service_test.go'), "go test './pkg/auth'");
  assert.equal(buildRunTestCommand('src/app.ts'), null);
});

test('buildBatchChatPrompt builds reference, review-changes, and explain-folder prompts', () => {
  assert.equal(
    buildBatchChatPrompt(['src/a.ts', 'src/b.ts'], 'reference', 'en'),
    '`@src/a.ts` `@src/b.ts`',
  );
  assert.match(buildBatchChatPrompt(['src/app.ts'], 'review-changes', 'zh'), /@src\/app\.ts/u);
  assert.match(buildBatchChatPrompt(['src/features'], 'explain-folder', 'en'), /@src\/features\//u);
  assert.doesNotMatch(buildBatchChatPromptInstruction('review-changes', 'zh'), /`/u);
  assert.doesNotMatch(buildBatchChatPromptInstruction('explain-folder', 'en'), /`/u);
});

test('closeTabsToRight closes only clean tabs strictly to the right of anchor', () => {
  let state = EMPTY_EDITOR_TABS_STATE;
  state = openOrActivateTab(state, 'a.ts');
  state = openOrActivateTab(state, 'b.ts');
  state = openOrActivateTab(state, 'c.ts');
  state = openOrActivateTab(state, 'd.ts');
  state = updateTabDraft(state, 'c.ts', 'unsaved edit');

  const next = closeTabsToRight(state, 'b.ts');
  assert.deepEqual(
    next.tabs.map((t) => t.path),
    ['a.ts', 'b.ts', 'c.ts'],
  );
  assert.equal(next.activePath, 'b.ts');
});

test('buildUnifiedFileDiff detects trailing newline differences and handles CRLF', () => {
  const nlDiff = buildUnifiedFileDiff('a.txt', 'hello\n', 'b.txt', 'hello');
  assert.equal(nlDiff.identical, false);
  assert.match(nlDiff.diff, /No newline at end of file/u);

  const crlfSame = buildUnifiedFileDiff('a.txt', 'a\r\nb\r\n', 'b.txt', 'a\nb\n');
  assert.equal(crlfSame.additions, 0);
  assert.equal(crlfSame.deletions, 0);
});

test('buildRunTestCommand escapes single quotes and resolveTreeSelection handles range+multi', () => {
  assert.equal(
    buildRunTestCommand("tests/it's.test.ts"),
    "npx tsx --test 'tests/it'\\''s.test.ts'",
  );

  const visible = ['a', 'b', 'c', 'd'];
  const combined = resolveTreeSelection(new Set(['a', 'd']), 'a', visible, 'c', {
    multi: true,
    range: true,
  });
  assert.deepEqual([...combined.selected].sort(), ['a', 'b', 'c', 'd']);
});
