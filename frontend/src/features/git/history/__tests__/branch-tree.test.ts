/**
 * @file 验证 Git 分支按 `/` 分组目录树构建、边界排序与分段区间计算规则。
 * @implementation 覆盖多级嵌套目录、缺省时间戳兜底排序、大小写排序、空输入、无 `/` 远端分支及多分支跨 `/` 高亮区间。
 * @updated 2026-12-17T00:07:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GitBranch } from '@shared/git/git-workbench';
import { buildBranchTree } from '../branch-tree';

const oid = 'a'.repeat(40);

function branch(name: string, kind: 'local' | 'remote', committedAt?: string): GitBranch {
  return { name, kind, oid, ...(committedAt ? { committedAt } : {}) };
}

test('buildBranchTree groups local branches by slash and sorts by latest commit in time mode', () => {
  const branches: GitBranch[] = [
    branch('main', 'local', '2026-12-15T10:00:00Z'),
    branch('feat/chat-json-render', 'local', '2026-12-14T10:00:00Z'),
    branch('feat/branch-context', 'local', '2026-12-16T12:00:00Z'),
    branch('ticket/t-004', 'local', '2026-12-16T08:00:00Z'),
  ];

  const tree = buildBranchTree(branches, 'time', 'local');
  assert.deepEqual(
    tree.map((n) => (n.kind === 'folder' ? `${n.name}/(${n.branchCount})` : n.label)),
    ['feat/(2)', 'ticket/(1)', 'main'],
  );

  const feat = tree[0];
  assert.ok(feat && feat.kind === 'folder');
  assert.deepEqual(
    feat.children.map((n) => (n.kind === 'branch' ? n.label : n.name)),
    ['branch-context', 'chat-json-render'],
  );
  // Segment range & full branch list accuracy for cross-slash highlight projection
  assert.deepEqual(feat.branchNames, ['feat/chat-json-render', 'feat/branch-context']);
  assert.equal(feat.branchNames[0]?.slice(feat.segStart, feat.segEnd), 'feat');
  const firstLeaf = feat.children[0];
  assert.ok(firstLeaf && firstLeaf.kind === 'branch');
  assert.equal(firstLeaf.branch.name.slice(firstLeaf.segStart, firstLeaf.segEnd), 'branch-context');
});

test('buildBranchTree places root leaves before folders in name mode and handles multi-level remotes', () => {
  const remotes: GitBranch[] = [
    branch('origin/feat/alpha', 'remote'),
    branch('origin/feat/sub/deep', 'remote'),
    branch('origin/main', 'remote'),
    branch('upstream/main', 'remote'),
  ];

  const tree = buildBranchTree(remotes, 'name', 'remote');
  assert.deepEqual(
    tree.map((n) => (n.kind === 'folder' ? `${n.name}/(${n.branchCount})` : n.label)),
    ['origin/(3)', 'upstream/(1)'],
  );

  const origin = tree[0];
  assert.ok(origin && origin.kind === 'folder');
  assert.deepEqual(
    origin.children.map((n) => (n.kind === 'folder' ? `${n.name}/(${n.branchCount})` : n.label)),
    ['main', 'feat/(2)'],
  );

  const feat = origin.children[1];
  assert.ok(feat && feat.kind === 'folder');
  assert.deepEqual(
    feat.children.map((n) => (n.kind === 'folder' ? `${n.name}/(${n.branchCount})` : n.label)),
    ['alpha', 'sub/(1)'],
  );
});

test('buildBranchTree falls back cleanly in time mode when committedAt is missing or invalid', () => {
  const branches: GitBranch[] = [
    branch('zeta/one', 'local'),
    branch('Alpha/two', 'local', 'invalid-date'),
    branch('main', 'local'),
    branch('Beta', 'local'),
  ];

  const tree = buildBranchTree(branches, 'time', 'local');
  assert.deepEqual(
    tree.map((n) => (n.kind === 'folder' ? `${n.name}/(${n.branchCount})` : n.label)),
    ['Beta', 'main', 'Alpha/(1)', 'zeta/(1)'],
  );
});

test('buildBranchTree handles empty input and flat remote names without slash', () => {
  assert.deepEqual(buildBranchTree([], 'time', 'local'), []);
  const flatRemote = buildBranchTree([branch('bare-remote', 'remote')], 'name', 'remote');
  assert.equal(flatRemote.length, 1);
  assert.equal(flatRemote[0]?.kind, 'branch');
  assert.equal(flatRemote[0]?.kind === 'branch' ? flatRemote[0].label : '', 'bare-remote');
});
