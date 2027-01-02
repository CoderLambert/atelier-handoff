/**
 * @file 针对独立代码审核发现的问题补充回归测试。
 * @implementation 覆盖插件 reduced-motion CSS 层叠顺序、code-explorer-ide buffer-actions 与分屏关闭组 ID、以及 api-studio SQLite 解构调用安全性。
 * @updated 2027-01-01T19:28:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  clearBufferExternalChange,
  markBufferExternalChange,
  markBufferLoaded,
  markBufferSaved,
  updateBufferDraft,
} from '../../examples/plugins/code-explorer-ide/src/client/editor-groups/buffer-actions.js';
import { openFileInGroup } from '../../examples/plugins/code-explorer-ide/src/client/editor-groups/tab-actions.js';
import { createEmptyEditorGroupsState } from '../../examples/plugins/code-explorer-ide/src/client/editor-groups/tree.js';
import { openApiStudioDb } from '../../examples/plugins/api-studio/src/worker/storage/sqlite-store.js';

const REPO_ROOT = process.cwd();

test('task-runner and git-release-pilot place prefers-reduced-motion AFTER component styles', () => {
  const trBundle = readFileSync(
    resolve(REPO_ROOT, 'examples/plugins/task-runner/dist/client/index.mjs'),
    'utf8',
  );
  const trPanesIdx = trBundle.lastIndexOf('.tr-task-row');
  const trReducedIdx = trBundle.lastIndexOf('prefers-reduced-motion: reduce');
  assert.ok(trReducedIdx > 0, 'task-runner bundle should contain prefers-reduced-motion');
  assert.ok(
    trReducedIdx > trBundle.indexOf('.tr-tab-btn'),
    'task-runner prefers-reduced-motion must appear after .tr-tab-btn rules',
  );
  assert.ok(trPanesIdx >= 0);

  const trIndexSrc = readFileSync(
    resolve(REPO_ROOT, 'examples/plugins/task-runner/src/client/index.tsx'),
    'utf8',
  );
  assert.match(
    trIndexSrc,
    /[\s\S]*\[\s*baseStylesText,\s*panesStylesText,\s*outputStylesText,\s*reducedMotionStylesText,?\s*\]/,
  );

  const grpIndexSrc = readFileSync(
    resolve(REPO_ROOT, 'examples/plugins/git-release-pilot/src/client/index.tsx'),
    'utf8',
  );
  assert.match(
    grpIndexSrc,
    /\[[\s\S]*baseStylesText,[\s\S]*surfaceStylesText,[\s\S]*composerStylesText,[\s\S]*reducedMotionStylesText[\s\S]*\]/,
  );
});

test('code-explorer-ide editor-groups buffer-actions preserve dirty/saved/external-change lifecycle', () => {
  let state = createEmptyEditorGroupsState();
  state = openFileInGroup(state, 'src/demo.ts', { groupId: state.activeGroupId });
  state = markBufferLoaded(state, 'src/demo.ts', 'const a = 1;', { mtimeMs: 100, fileSize: 12 });
  assert.equal(state.buffers['src/demo.ts']?.isDirty, false);
  assert.equal(state.buffers['src/demo.ts']?.savedContent, 'const a = 1;');

  state = updateBufferDraft(state, 'src/demo.ts', 'const a = 2;');
  assert.equal(state.buffers['src/demo.ts']?.isDirty, true);
  assert.equal(state.buffers['src/demo.ts']?.draftContent, 'const a = 2;');

  state = markBufferSaved(state, 'src/demo.ts', 'const a = 2;', { mtimeMs: 200, fileSize: 12 });
  assert.equal(state.buffers['src/demo.ts']?.isDirty, false);
  assert.equal(state.buffers['src/demo.ts']?.mtimeMs, 200);

  state = markBufferExternalChange(state, 'src/demo.ts', 'modified');
  assert.ok(state.buffers['src/demo.ts']?.externalChange);
  state = clearBufferExternalChange(state, 'src/demo.ts');
  assert.equal(state.buffers['src/demo.ts']?.externalChange, undefined);
});

test('code-explorer-ide SplitEditorLayout closes dirty tab in originating pendingCloseGroupId', () => {
  const src = readFileSync(
    resolve(
      REPO_ROOT,
      'examples/plugins/code-explorer-ide/src/client/code-viewer/SplitEditorLayout.tsx',
    ),
    'utf8',
  );
  assert.match(src, /const targetGroupId = pendingCloseGroupId \?\? activeGroupId;/);
  assert.doesNotMatch(src, /editorTabs\.closeTabInGroup\(activeGroupId,\s*target\)/);
});

test('api-studio openApiStudioDb loadAllFullCollections works safely when destructured', () => {
  const dir = mkdtempSync(join(tmpdir(), 'api-studio-destruct-'));
  const db = openApiStudioDb(join(dir, 'studio.sqlite'));
  try {
    const { loadAllFullCollections, upsertCollection } = db;
    upsertCollection({
      id: 'col-1',
      name: 'Users',
      description: '',
      folders: [],
      endpoints: [],
      schemas: [],
      updatedAt: '2026-12-26T00:00:00.000Z',
    });
    const all = loadAllFullCollections();
    assert.equal(all.length, 1);
    assert.equal(all[0]?.id, 'col-1');
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
