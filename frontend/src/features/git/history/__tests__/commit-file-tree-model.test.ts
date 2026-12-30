/**
 * @file 验证提交详情文件树构建、路径压缩与筛选排序逻辑。
 * @implementation 覆盖空列表、单链目录压缩、目录优先字母序排序、大小写无关与重命名路径筛选、以及扁平导航序列一致性。
 * @updated 2026-12-29T02:29:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GitCommitFileSummary } from '@shared/git/git-workbench';
import { buildCompactedCommitFileTree, type CommitFileTreeNode } from '../commit-file-tree-model';

function makeFile(
  path: string,
  overrides: Partial<GitCommitFileSummary> = {},
): GitCommitFileSummary {
  return {
    path,
    status: 'M',
    oldMode: '100644',
    newMode: '100644',
    added: 3,
    removed: 1,
    binary: false,
    submodule: false,
    blobSize: 120,
    ...overrides,
  };
}

function collectFolderLabels(nodes: readonly CommitFileTreeNode[]): string[] {
  const out: string[] = [];
  for (const node of nodes) {
    if (node.kind === 'folder') {
      out.push(node.label);
      out.push(...collectFolderLabels(node.children));
    }
  }
  return out;
}

test('returns empty tree and ordered list for empty input', () => {
  const result = buildCompactedCommitFileTree([], '');
  assert.deepEqual(result.roots, []);
  assert.deepEqual(result.orderedFiles, []);
  assert.equal(result.totalMatched, 0);
});

test('compacts single-child directory chains GitHub PR style', () => {
  const files = [
    makeFile('frontend/src/features/git/history/commit-detail-pane.tsx'),
    makeFile('frontend/src/features/git/history/commit-file-card.tsx'),
  ];
  const result = buildCompactedCommitFileTree(files, '');
  assert.equal(result.roots.length, 1);
  const root = result.roots[0];
  assert.equal(root?.kind, 'folder');
  if (root?.kind === 'folder') {
    assert.equal(root.label, 'frontend/src/features/git/history');
    assert.equal(root.path, 'frontend/src/features/git/history');
    assert.equal(root.children.length, 2);
    assert.equal(root.fileCount, 2);
    assert.deepEqual(
      root.children.map((child) => child.label),
      ['commit-detail-pane.tsx', 'commit-file-card.tsx'],
    );
  }
});

test('does not compact folders that branch into multiple children', () => {
  const files = [
    makeFile('src/app/main.ts'),
    makeFile('src/features/git/index.ts'),
    makeFile('src/features/git/board.tsx'),
  ];
  const result = buildCompactedCommitFileTree(files, '');
  assert.equal(result.roots.length, 1);
  const srcNode = result.roots[0];
  assert.equal(srcNode?.kind, 'folder');
  if (srcNode?.kind === 'folder') {
    assert.equal(srcNode.label, 'src');
    assert.deepEqual(
      srcNode.children.map((c) => c.label),
      ['app', 'features/git'],
    );
  }
  assert.deepEqual(collectFolderLabels(result.roots), ['src', 'app', 'features/git']);
});

test('sorts folders before files and orders siblings alphabetically', () => {
  const files = [
    makeFile('z.md'),
    makeFile('a.md'),
    makeFile('dir-b/file.ts'),
    makeFile('dir-a/file.ts'),
  ];
  const result = buildCompactedCommitFileTree(files, '');
  assert.deepEqual(
    result.roots.map((n) => `${n.kind}:${n.label}`),
    ['folder:dir-a', 'folder:dir-b', 'file:a.md', 'file:z.md'],
  );
  assert.deepEqual(
    result.orderedFiles.map((item) => item.file.path),
    ['dir-a/file.ts', 'dir-b/file.ts', 'a.md', 'z.md'],
  );
});

test('filters case-insensitively across both path and previousPath', () => {
  const files = [
    makeFile('src/alpha.ts'),
    makeFile('src/NewName.ts', { status: 'R', previousPath: 'src/LegacyWidget.ts' }),
    makeFile('docs/readme.md'),
  ];

  const byCurrent = buildCompactedCommitFileTree(files, 'ALPHA');
  assert.deepEqual(
    byCurrent.orderedFiles.map((item) => item.file.path),
    ['src/alpha.ts'],
  );
  assert.equal(byCurrent.totalMatched, 1);

  const byPrevious = buildCompactedCommitFileTree(files, 'legacywidget');
  assert.deepEqual(
    byPrevious.orderedFiles.map((item) => item.file.path),
    ['src/NewName.ts'],
  );
  assert.equal(byPrevious.orderedFiles[0]?.originalIndex, 1);

  const noMatch = buildCompactedCommitFileTree(files, 'nonexistent-xyz');
  assert.deepEqual(noMatch.roots, []);
  assert.deepEqual(noMatch.orderedFiles, []);
  assert.equal(noMatch.totalMatched, 0);
});

test('preserves originalIndex and commitFileKey even when filtered or reordered', () => {
  const files = [makeFile('README.md'), makeFile('src/b.ts'), makeFile('src/a.ts')];
  const result = buildCompactedCommitFileTree(files, '');
  assert.deepEqual(
    result.orderedFiles.map((item) => ({
      path: item.file.path,
      originalIndex: item.originalIndex,
      key: item.key,
    })),
    [
      { path: 'src/a.ts', originalIndex: 2, key: '2:src/a.ts' },
      { path: 'src/b.ts', originalIndex: 1, key: '1:src/b.ts' },
      { path: 'README.md', originalIndex: 0, key: '0:README.md' },
    ],
  );
});
