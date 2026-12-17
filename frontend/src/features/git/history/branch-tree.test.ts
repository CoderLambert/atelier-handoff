/**
 * @file 验证 Git 分支按 `/` 分组目录树构建与排序规则。
 * @implementation 覆盖多级嵌套目录、本地/远端分支拆分、按时间与按名称排序及子树计数。
 * @updated 2026-12-16T17:55:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GitBranch } from '@shared/git/git-workbench';
import { buildBranchTree } from './branch-tree';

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
