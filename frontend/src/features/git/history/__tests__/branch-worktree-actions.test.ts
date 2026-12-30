/**
 * @file 验证本地分支右键「工作树 ▸」子菜单项按 scope、state 与桌面环境正确组装。
 * @implementation 覆盖 project 隐藏删除、managed/external 跳转标签页策略、missing/snapshotted 禁用打开目录及 Web 端隐藏打开目录。
 * @updated 2026-12-16T05:55:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { GitBranch, GitWorktree } from '@shared/git/git-workbench';
import {
  buildBranchWorktreeMenuItem,
  findOccupiedWorktree,
  resolveBranchWorktreeTab,
} from '../branch-worktree-actions';

const t = (key: string) => key;

function makeBranch(overrides: Partial<GitBranch> = {}): GitBranch {
  return {
    name: 'feat/demo',
    kind: 'local',
    oid: 'a'.repeat(40),
    worktreeId: 'wt-1',
    ...overrides,
  };
}

function makeWorktree(overrides: Partial<GitWorktree> = {}): GitWorktree {
  return {
    id: 'wt-1',
    path: '/tmp/wt-1',
    branch: 'feat/demo',
    head: 'a'.repeat(40),
    scope: 'managed',
    state: 'ready',
    locked: false,
    ...overrides,
  };
}

test('returns null for remote branches or branches without matched worktree', () => {
  const remote = buildBranchWorktreeMenuItem({
    branch: makeBranch({ kind: 'remote' }),
    worktree: makeWorktree(),
    canOpenDirectory: true,
    t,
    onJumpToWorktree: () => {},
    onOpenDirectory: () => {},
    onRequestRemove: () => {},
  });
  assert.equal(remote, null);

  const missing = buildBranchWorktreeMenuItem({
    branch: makeBranch(),
    worktree: undefined,
    canOpenDirectory: true,
    t,
    onJumpToWorktree: () => {},
    onOpenDirectory: () => {},
    onRequestRemove: () => {},
  });
  assert.equal(missing, null);
});

test('project worktree hides remove action and jumps to files tab', () => {
  let jumped: [string, string] | null = null;
  const item = buildBranchWorktreeMenuItem({
    branch: makeBranch(),
    worktree: makeWorktree({ id: 'proj-1', scope: 'project', state: 'ready' }),
    canOpenDirectory: true,
    t,
    onJumpToWorktree: (id, tab) => {
      jumped = [id, tab];
    },
    onOpenDirectory: () => {},
    onRequestRemove: () => {},
  });
  assert.ok(item?.children);
  const labels = item.children.filter((c) => !c.divider).map((c) => c.label);
  assert.deepEqual(labels, ['branch.contextWorktreeSwitch', 'branch.contextWorktreeOpenDir']);
  item.children[0]?.onClick?.();
  assert.deepEqual(jumped, ['proj-1', 'files']);
});

test('external worktree jumps to worktrees tab and includes danger remove action', () => {
  let jumped: [string, string] | null = null;
  let removedId: string | null = null;
  const wt = makeWorktree({ id: 'external-' + 'a'.repeat(64), scope: 'external', state: 'ready' });
  const item = buildBranchWorktreeMenuItem({
    branch: makeBranch({ worktreeId: wt.id }),
    worktree: wt,
    canOpenDirectory: false,
    t,
    onJumpToWorktree: (id, tab) => {
      jumped = [id, tab];
    },
    onOpenDirectory: () => {},
    onRequestRemove: (target) => {
      removedId = target.id;
    },
  });
  assert.ok(item?.children);
  const actionItems = item.children.filter((c) => !c.divider);
  assert.deepEqual(
    actionItems.map((c) => c.label),
    ['branch.contextWorktreeSwitch', 'branch.contextWorktreeRemove'],
  );
  assert.equal(actionItems[1]?.danger, true);
  actionItems[0]?.onClick?.();
  actionItems[1]?.onClick?.();
  assert.deepEqual(jumped, [wt.id, 'worktrees']);
  assert.equal(removedId, wt.id);
});

test('snapshotted managed worktree disables open directory and jumps to worktrees tab', () => {
  let jumped: [string, string] | null = null;
  const wt = makeWorktree({ scope: 'managed', state: 'snapshotted' });
  const item = buildBranchWorktreeMenuItem({
    branch: makeBranch(),
    worktree: wt,
    canOpenDirectory: true,
    t,
    onJumpToWorktree: (id, tab) => {
      jumped = [id, tab];
    },
    onOpenDirectory: () => {},
    onRequestRemove: () => {},
  });
  assert.ok(item?.children);
  const openDir = item.children.find((c) => c.label === 'branch.contextWorktreeOpenDir');
  assert.equal(openDir?.disabled, true);
  item.children[0]?.onClick?.();
  assert.deepEqual(jumped, ['wt-1', 'worktrees']);
});

test('findOccupiedWorktree resolves another worktree for local and remote branches', () => {
  const mainWt = makeWorktree({ id: 'wt-main', scope: 'project', branch: 'feat/demo' });
  const ticketWt = makeWorktree({ id: 'wt-ticket', scope: 'managed', branch: 'ticket/t-004' });
  const extWt = makeWorktree({ id: 'wt-ext', scope: 'external', branch: 'feat/ext' });
  const worktrees = [mainWt, ticketWt, extWt];

  // From ticket worktree, clicking local feat/demo jumps to main worktree -> files tab
  const localOccupied = findOccupiedWorktree(
    makeBranch({ name: 'feat/demo', worktreeId: 'wt-main' }),
    'wt-ticket',
    worktrees,
  );
  assert.ok(localOccupied);
  assert.equal(localOccupied.id, 'wt-main');
  assert.equal(resolveBranchWorktreeTab(localOccupied), 'files');

  // Clicking current worktree's own branch does not redirect
  assert.equal(
    findOccupiedWorktree(
      makeBranch({ name: 'ticket/t-004', worktreeId: 'wt-ticket' }),
      'wt-ticket',
      worktrees,
    ),
    undefined,
  );

  // Remote branch whose local branch is checked out in an external worktree jumps to worktrees tab
  const remoteOccupied = findOccupiedWorktree(
    makeBranch({ kind: 'remote', name: 'origin/feat/ext', worktreeId: undefined }),
    'wt-ticket',
    worktrees,
  );
  assert.ok(remoteOccupied);
  assert.equal(remoteOccupied.id, 'wt-ext');
  assert.equal(resolveBranchWorktreeTab(remoteOccupied), 'worktrees');
});
