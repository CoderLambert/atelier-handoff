/**
 * @file 验证提交详情面板的文件折叠键与默认/全部折叠策略。
 * @implementation 覆盖超大原始补丁、多文件默认折叠、单文件豁免、无路径原始片段以及基于摘要 blobSize 的默认折叠规则。
 * @updated 2026-12-28T23:58:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { GitCommitFileSummary } from '@shared/git/git-workbench';
import type { PatchFile } from '../../diff-model';
import {
  commitFileKey,
  getAllCollapsedKeys,
  getAllCollapsedSummaryKeys,
  getInitialCollapsedKeys,
  getInitialCollapsedSummaryKeys,
  patchFileKey,
} from '../commit-diff-collapse';

function textFile(path: string, added = 5, removed = 2): PatchFile {
  return { kind: 'text', path, hunks: [], metadata: [], added, removed };
}

function rawFile(path: string | undefined, size: number, binary = false): PatchFile {
  return { kind: 'raw', path, text: 'x'.repeat(size), binary };
}

function summaryFile(
  path: string,
  overrides: Partial<GitCommitFileSummary> = {},
): GitCommitFileSummary {
  return {
    path,
    status: 'M',
    oldMode: '100644',
    newMode: '100644',
    added: 5,
    removed: 2,
    binary: false,
    submodule: false,
    blobSize: 1024,
    ...overrides,
  };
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

test('getInitialCollapsedSummaryKeys expands first 3 eligible files and collapses large blobSize, binary, and trailing files', () => {
  const s0 = summaryFile('.oxlintrc.json', { added: 10, removed: 6, blobSize: 3200 });
  const s1 = summaryFile('examples/plugins/api-studio/dist/client/index.mjs', {
    added: 6,
    removed: 6,
    blobSize: 620_000,
  });
  const s2 = summaryFile('src/a.ts', { added: 4, removed: 2, blobSize: 1200 });
  const s3 = summaryFile('logo.png', { added: null, removed: null, binary: true, blobSize: 8192 });
  const s4 = summaryFile('src/b.ts', { added: 3, removed: 1, blobSize: 900 });
  const s5 = summaryFile('src/c.ts', { added: 2, removed: 1, blobSize: 800 });
  const files: GitCommitFileSummary[] = [s0, s1, s2, s3, s4, s5];

  const collapsed = getInitialCollapsedSummaryKeys(files);
  assert.equal(collapsed.has(commitFileKey(s0, 0)), false);
  assert.equal(collapsed.has(commitFileKey(s1, 1)), true); // blobSize > 100_000
  assert.equal(collapsed.has(commitFileKey(s2, 2)), false);
  assert.equal(collapsed.has(commitFileKey(s3, 3)), true); // binary
  assert.equal(collapsed.has(commitFileKey(s4, 4)), false); // 3rd eligible file
  assert.equal(collapsed.has(commitFileKey(s5, 5)), true); // 4th eligible -> collapsed
});

test('getInitialCollapsedSummaryKeys keeps single-file commit expanded even when large', () => {
  const files = [summaryFile('dist/bundle.mjs', { added: 6, removed: 6, blobSize: 620_000 })];
  assert.equal(getInitialCollapsedSummaryKeys(files).size, 0);
  assert.equal(getAllCollapsedSummaryKeys(files).size, 1);
});

test('getInitialCollapsedSummaryKeys collapses files with unknown (null) blobSize in multi-file commits', () => {
  const s0 = summaryFile('src/known.ts', { added: 3, removed: 1, blobSize: 512 });
  const s1 = summaryFile('src/unknown-size.ts', { added: 2, removed: 0, blobSize: null });
  const collapsed = getInitialCollapsedSummaryKeys([s0, s1]);
  assert.equal(collapsed.has(commitFileKey(s0, 0)), false);
  assert.equal(collapsed.has(commitFileKey(s1, 1)), true);
});
