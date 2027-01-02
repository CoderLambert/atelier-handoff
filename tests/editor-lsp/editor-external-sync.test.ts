/**
 * @file 回归测试：验证生产级外部文件同步（chokidar 原子写监听、jsdiff 最小行级编辑计算与标签外部变更状态机）。
 * @implementation 端到端覆盖原子 rename 覆盖写、最小 diff 等价性与局部范围、以及脏/删除标签冲突标记与清除。
 * @updated 2026-12-21T08:27:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { watch as chokidarWatch } from 'chokidar';
import {
  applyMinimalLineEditsForTest,
  computeMinimalLineEdits,
} from '../../frontend/src/components/code/monaco-minimal-edit.js';
import {
  clearTabExternalChange,
  EMPTY_EDITOR_TABS_STATE,
  getEditorTab,
  markTabExternalChange,
  markTabLoaded,
  markTabSaved,
  openOrActivateTab,
  updateTabDraft,
} from '../../examples/plugins/code-explorer-ide/src/client/editor-tabs-store.js';

test('computeMinimalLineEdits produces minimal non-overlapping hunks and reconstructs target text across edge cases', () => {
  const cases: readonly { readonly name: string; readonly prev: string; readonly next: string }[] =
    [
      {
        name: 'single middle line change',
        prev: 'line1\nline2\nline3\nline4\n',
        next: 'line1\nline2-updated\nline3\nline4\n',
      },
      {
        name: 'insert lines at top and bottom',
        prev: 'a\nb\nc\n',
        next: 'header\na\nb\nc\nfooter\n',
      },
      {
        name: 'delete middle lines',
        prev: '1\n2\n3\n4\n5\n',
        next: '1\n5\n',
      },
      {
        name: 'multiple disjoint hunks',
        prev: 'a\nb\nc\nd\ne\nf\n',
        next: 'a\nB\nc\nd\nE\nf\n',
      },
      {
        name: 'trailing newline added',
        prev: 'alpha\nbeta',
        next: 'alpha\nbeta\n',
      },
      {
        name: 'trailing newline removed',
        prev: 'alpha\nbeta\n',
        next: 'alpha\nbeta',
      },
      {
        name: 'empty to non-empty',
        prev: '',
        next: 'hello\nworld\n',
      },
      {
        name: 'non-empty to empty',
        prev: 'hello\nworld\n',
        next: '',
      },
      {
        name: 'CRLF line endings',
        prev: 'one\r\ntwo\r\nthree\r\n',
        next: 'one\r\nTWO\r\nthree\r\n',
      },
    ];

  for (const tc of cases) {
    const edits = computeMinimalLineEdits(tc.prev, tc.next);
    const applied = applyMinimalLineEditsForTest(tc.prev, edits);
    assert.equal(applied, tc.next, `Failed reconstruction for case: ${tc.name}`);
  }

  // Specifically assert single middle line edit does NOT touch line 1 or line 4.
  const midEdits = computeMinimalLineEdits(
    'line1\nline2\nline3\nline4\n',
    'line1\nline2-updated\nline3\nline4\n',
  );
  assert.equal(midEdits.length, 1);
  assert.equal(midEdits[0]?.startLineNumber, 2);
  assert.equal(midEdits[0]?.endLineNumber, 3);
  assert.equal(midEdits[0]?.endColumn, 1);

  // Identical text emits zero edits.
  assert.deepEqual(computeMinimalLineEdits('same\n', 'same\n'), []);
});

test('chokidar directory watch survives atomic write-and-rename and detects unlink', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-chokidar-sync-'));
  const target = join(dir, 'sample.ts');
  const tmpFile = join(dir, 'sample.ts.tmp');
  await writeFile(target, 'export const v = 1;\n', 'utf8');

  const events: Array<{ type: string; path: string }> = [];
  const watcher = chokidarWatch(dir, {
    persistent: false,
    followSymlinks: false,
    ignoreInitial: true,
    depth: 0,
    atomic: 120,
    awaitWriteFinish: { stabilityThreshold: 40, pollInterval: 15 },
  });

  try {
    await new Promise<void>((resolveReady) => {
      watcher.once('ready', () => resolveReady());
    });

    watcher.on('change', (p) => events.push({ type: 'change', path: p }));
    watcher.on('add', (p) => events.push({ type: 'add', path: p }));
    watcher.on('unlink', (p) => events.push({ type: 'unlink', path: p }));

    // Simulate atomic save (like Prettier, Claude Edit/Write, git checkout, vim).
    await writeFile(tmpFile, 'export const v = 2;\n', 'utf8');
    await rename(tmpFile, target);

    const waitFor = async (predicate: () => boolean, timeoutMs = 2000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (predicate()) return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return false;
    };

    const sawAtomicUpdate = await waitFor(() =>
      events.some((e) => e.path === target && (e.type === 'change' || e.type === 'add')),
    );
    assert.equal(sawAtomicUpdate, true, 'chokidar should detect atomic rename overwrite');

    await unlink(target);
    const sawUnlink = await waitFor(() =>
      events.some((e) => e.path === target && e.type === 'unlink'),
    );
    assert.equal(sawUnlink, true, 'chokidar should detect external file deletion');
  } finally {
    await watcher.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('editor-tabs-store tracks externalChange modified/deleted and clears on reload or save', () => {
  let state = openOrActivateTab(EMPTY_EDITOR_TABS_STATE, 'src/a.ts');
  state = markTabLoaded(state, 'src/a.ts', 'const a = 1;\n', { mtimeMs: 100 });
  state = updateTabDraft(state, 'src/a.ts', 'const a = 2;\n');
  assert.equal(getEditorTab(state, 'src/a.ts')?.isDirty, true);

  state = markTabExternalChange(state, 'src/a.ts', 'modified');
  assert.equal(getEditorTab(state, 'src/a.ts')?.externalChange, 'modified');
  assert.equal(getEditorTab(state, 'src/a.ts')?.draftContent, 'const a = 2;\n');

  state = clearTabExternalChange(state, 'src/a.ts');
  assert.equal(getEditorTab(state, 'src/a.ts')?.externalChange, undefined);

  state = markTabExternalChange(state, 'src/a.ts', 'deleted');
  assert.equal(getEditorTab(state, 'src/a.ts')?.externalChange, 'deleted');

  state = markTabSaved(state, 'src/a.ts', 'const a = 2;\n', { mtimeMs: 200 });
  assert.equal(getEditorTab(state, 'src/a.ts')?.externalChange, undefined);
  assert.equal(getEditorTab(state, 'src/a.ts')?.isDirty, false);
});
