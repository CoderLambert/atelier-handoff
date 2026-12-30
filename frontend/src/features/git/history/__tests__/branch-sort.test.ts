/**
 * @file 验证 Git 分支排序（按最近提交时间 / 按名称）与远端分支本地名推导逻辑。
 * @implementation 覆盖时间倒序、缺失时间兜底、不区分大小写名称排序以及多层级远端分支名剥离。
 * @updated 2026-12-11T08:44:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GitBranch } from '@shared/git/git-workbench';
import { resolveRemoteCheckoutTarget, sortBranches } from '../branch-sort';

const SAMPLE_BRANCHES: GitBranch[] = [
  {
    name: 'origin/alpha',
    kind: 'remote',
    oid: '1111111111111111111111111111111111111111',
    committedAt: '2026-12-01T10:00:00Z',
  },
  {
    name: 'origin/Zebra',
    kind: 'remote',
    oid: '2222222222222222222222222222222222222222',
    committedAt: '2026-12-10T10:00:00Z',
  },
  {
    name: 'origin/beta',
    kind: 'remote',
    oid: '3333333333333333333333333333333333333333',
  },
  {
    name: 'origin/feat/mid',
    kind: 'remote',
    oid: '4444444444444444444444444444444444444444',
    committedAt: '2026-12-05T10:00:00Z',
  },
];

test('sortBranches sorts newest committer timestamp first and places missing timestamps last', () => {
  const sorted = sortBranches(SAMPLE_BRANCHES, 'time');
  assert.deepEqual(
    sorted.map((b) => b.name),
    ['origin/Zebra', 'origin/feat/mid', 'origin/alpha', 'origin/beta'],
  );
});

test('sortBranches sorts case-insensitively by branch name in name mode', () => {
  const sorted = sortBranches(SAMPLE_BRANCHES, 'name');
  assert.deepEqual(
    sorted.map((b) => b.name),
    ['origin/alpha', 'origin/beta', 'origin/feat/mid', 'origin/Zebra'],
  );
});

test('resolveRemoteCheckoutTarget strips only the remote prefix', () => {
  assert.equal(resolveRemoteCheckoutTarget('origin/main'), 'main');
  assert.equal(
    resolveRemoteCheckoutTarget('origin/feat/chat-json-render'),
    'feat/chat-json-render',
  );
  assert.equal(resolveRemoteCheckoutTarget('upstream/release/v2'), 'release/v2');
  assert.equal(resolveRemoteCheckoutTarget('main'), 'main');
});
