/**
 * @file 验证 Git 补丁展示数据。
 * @implementation 核对多文件、带引号路径、换行标记、大补丁与合并补丁路径保留及分栏差异行对齐。
 * @updated 2026-12-28T16:45:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { describeGitPatch, splitDiffRows } from '../diff-model';

const patch = [
  'diff --git "a/\\344\\270\\255\\346\\226\\207.ts" "b/\\344\\270\\255\\346\\226\\207.ts"',
  'index 0123456..abcdef0 100644',
  '--- "a/\\344\\270\\255\\346\\226\\207.ts"',
  '+++ "b/\\344\\270\\255\\346\\226\\207.ts"',
  '@@ -8,2 +9,3 @@ function test() {',
  ' const stable = true;',
  '-const old = 1;',
  '\\ No newline at end of file',
  '+const next = 2;',
  '+export { next };',
  '\\ No newline at end of file',
  '',
].join('\n');
const binary = 'diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n';
const merged = 'diff --cc conflict.ts\n@@@ -1,1 -1,1 +1,1 @@@\n++export {};\n';

test('shows Git paths, independent old and new line numbers and newline markers', () => {
  const [file] = describeGitPatch(patch, undefined);
  assert.ok(file?.kind === 'text');
  const [hunk] = file.hunks;
  assert.equal(file.path, '中文.ts');
  assert.deepEqual([file.added, file.removed], [2, 1]);
  assert.ok(hunk);
  assert.deepEqual(hunk.lines, [
    { kind: 'context', oldLine: 8, newLine: 9, text: 'const stable = true;' },
    { kind: 'removed', oldLine: 9, newLine: null, text: 'const old = 1;', noFinalNewline: true },
    { kind: 'added', oldLine: null, newLine: 10, text: 'const next = 2;' },
    { kind: 'added', oldLine: null, newLine: 11, text: 'export { next };', noFinalNewline: true },
  ]);
});

test('preserves raw sections alongside a structured file when the commit mixes formats', () => {
  const [text, image, conflict] = describeGitPatch(patch + binary + merged, undefined);
  assert.equal(text?.kind, 'text');
  assert.deepEqual(image, { kind: 'raw', path: 'logo.png', text: binary, binary: true });
  assert.deepEqual(conflict, { kind: 'raw', path: 'conflict.ts', text: merged, binary: false });
});

test('preserves file path and deleted flag for oversized raw sections in multi-file commits', () => {
  const oversizedMinified = [
    'diff --git a/examples/plugins/api-studio/dist/client/index.mjs b/examples/plugins/api-studio/dist/client/index.mjs',
    'index e6f432b5..08e78b08 100644',
    '--- a/examples/plugins/api-studio/dist/client/index.mjs',
    '+++ b/examples/plugins/api-studio/dist/client/index.mjs',
    '@@ -1,1 +1,1 @@',
    '-' + 'a'.repeat(300_000),
    '+' + 'b'.repeat(300_000),
    '',
  ].join('\n');
  const oversizedDeleted = [
    'diff --git "a/\\344\\270\\255\\346\\226\\207/bundle.js" "b/\\344\\270\\255\\346\\226\\207/bundle.js"',
    'deleted file mode 100644',
    'index 1111111..0000000',
    '--- "a/\\344\\270\\255\\346\\226\\207/bundle.js"',
    '+++ /dev/null',
    '@@ -1,1 +0,0 @@',
    '-' + 'c'.repeat(520_000),
    '',
  ].join('\n');
  const combinedQuoted = [
    'diff --combined "dir/\\344\\270\\255\\346\\226\\207.ts"',
    '@@@ -1,1 -1,1 +1,1 @@@',
    '++export const ok = true;',
    '',
  ].join('\n');

  const files = describeGitPatch(
    patch + oversizedMinified + oversizedDeleted + combinedQuoted,
    undefined,
  );
  assert.equal(files.length, 4);
  assert.equal(files[0]?.kind, 'text');
  assert.equal(files[1]?.kind, 'raw');
  assert.equal(files[1]?.path, 'examples/plugins/api-studio/dist/client/index.mjs');
  assert.equal(files[1]?.deleted, undefined);
  assert.equal(files[2]?.kind, 'raw');
  assert.equal(files[2]?.path, '中文/bundle.js');
  assert.equal(files[2]?.deleted, true);
  assert.equal(files[3]?.kind, 'raw');
  assert.equal(files[3]?.path, 'dir/中文.ts');
});

test('keeps the requested path and source text for untracked and oversized patches', () => {
  const trackedShape = '--- /dev/null\n+++ b/notes.ts\n@@ -0,0 +1 @@\n+const x = 1;\n';
  const [file] = describeGitPatch(trackedShape, 'b/notes.ts');
  assert.equal(file?.path, 'b/notes.ts');
  const large = '--- /dev/null\n+++ bulk.ts\n@@ -0,0 +1,8001 @@\n' + '+text\n'.repeat(8001);
  assert.deepEqual(describeGitPatch(large, 'bulk.ts'), [
    { kind: 'raw', path: 'bulk.ts', text: large, binary: false },
  ]);
});

test('split diff aligns context and pairs changed lines with room for extra additions', () => {
  const [file] = describeGitPatch(
    '--- a.txt\n+++ a.txt\n@@ -1,2 +1,3 @@\n same\n-old\n+new\n+extra\n',
    'a.txt',
  );
  assert.ok(file?.kind === 'text' && file.hunks[0]);
  assert.deepEqual(
    splitDiffRows(file.hunks[0].lines).map(({ before, after }) => [
      before?.oldLine ?? null,
      before?.text ?? null,
      after?.newLine ?? null,
      after?.text ?? null,
    ]),
    [
      [1, 'same', 1, 'same'],
      [2, 'old', 2, 'new'],
      [null, null, 3, 'extra'],
    ],
  );
});

test('extracts clean path without a/ or b/ prefix for diff --cc with ---/+++ headers', () => {
  const conflictWithHeaders = [
    'diff --cc src/conflict.ts',
    'index 1111111,2222222..3333333',
    '--- a/src/conflict.ts',
    '+++ b/src/conflict.ts',
    '@@@ -1,1 -1,1 +1,1 @@@',
    '++export {};',
    '',
  ].join('\n');
  const deletedConflict = [
    'diff --cc src/removed.ts',
    'deleted file mode 100644,100644',
    '--- a/src/removed.ts',
    '+++ /dev/null',
    '@@@ -1,1 -1,1 +0,0 @@@',
    '--export {};',
    '',
  ].join('\n');
  const files = describeGitPatch(conflictWithHeaders + deletedConflict, undefined);
  assert.equal(files.length, 2);
  assert.equal(files[0]?.path, 'src/conflict.ts');
  assert.equal(files[0]?.deleted, undefined);
  assert.equal(files[1]?.path, 'src/removed.ts');
  assert.equal(files[1]?.deleted, true);
});
