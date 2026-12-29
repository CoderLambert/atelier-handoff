/**
 * @file 验证提交详情面板的文件折叠键与默认/全部折叠策略。
 * @implementation 覆盖超大原始补丁、多文件默认折叠、单文件豁免以及无路径原始片段的全量折叠。
 * @updated 2026-12-28T16:46:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PatchFile } from '../diff-model';
import { getAllCollapsedKeys, getInitialCollapsedKeys, patchFileKey } from './commit-diff-collapse';

function textFile(path: string, added = 5, removed = 2): PatchFile {
  return { kind: 'text', path, hunks: [], metadata: [], added, removed };
}

function rawFile(path: string | undefined, size: number, binary = false): PatchFile {
  return { kind: 'raw', path, text: 'x'.repeat(size), binary };
}

test('getInitialCollapsedKeys collapses oversized raw files even at early indices', () => {
  const f0 = textFile('.oxlintrc.json', 10, 6);
  const f1 = rawFile('examples/plugins/api-studio/dist/client/index.mjs', 620_000);
  const f2 = textFile('src/a.ts', 4, 2);
  const f3 = textFile('src/b.ts', 3, 1);
  const f4 = textFile('src/c.ts', 2, 1);
  const files: PatchFile[] = [f0, f1, f2, f3, f4];

  const collapsed = getInitialCollapsedKeys(files);
  assert.equal(collapsed.has(patchFileKey(f0, 0)), false);
  assert.equal(collapsed.has(patchFileKey(f1, 1)), true);
  assert.equal(collapsed.has(patchFileKey(f2, 2)), false);
  assert.equal(collapsed.has(patchFileKey(f3, 3)), true);
  assert.equal(collapsed.has(patchFileKey(f4, 4)), true);
});

test('getInitialCollapsedKeys collapses oversized raw files in small multi-file commits', () => {
  const f0 = textFile('src/app.ts', 5, 1);
  const f1 = rawFile('dist/bundle.mjs', 120_000);
  const files: PatchFile[] = [f0, f1];

  const collapsed = getInitialCollapsedKeys(files);
  assert.equal(collapsed.has(patchFileKey(f0, 0)), false);
  assert.equal(collapsed.has(patchFileKey(f1, 1)), true);
});

test('getInitialCollapsedKeys keeps single-file commit expanded', () => {
  const files: PatchFile[] = [rawFile('dist/bundle.mjs', 620_000)];
  assert.equal(getInitialCollapsedKeys(files).size, 0);
});

test('getAllCollapsedKeys includes every file including raw and pathless fallback sections', () => {
  const files: PatchFile[] = [
    textFile('src/a.ts'),
    rawFile('dist/index.mjs', 620_000),
    rawFile('logo.png', 100, true),
    rawFile(undefined, 200),
  ];

  const all = getAllCollapsedKeys(files);
  assert.equal(all.size, 4);
  files.forEach((file, idx) => {
    assert.equal(all.has(patchFileKey(file, idx)), true);
  });
});
