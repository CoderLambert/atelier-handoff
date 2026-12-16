/**
 * @file 验证工作树目录定位、安全删除（managed/external）、会话解绑与分支合并判定。
 * @implementation 覆盖主工作树保护、锁与占用拦截、未归档 reclaim 独立错误码、脏目录强删与安全删分支解耦、崩溃安全解绑与快照清理。
 * @updated 2026-12-16T05:52:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import type { Project, Session } from '#shared/types.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import { Store } from '#server/store.js';
import { DevelopmentWorktrees, LocalGit } from '#server/modules/git/index.js';

function runGit(cwd: string, args: string[]) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim();
}

function createFixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'atelier-wt-remove-')));
  const dataDir = join(root, 'data');
  const repoDir = join(root, 'repo');
  execFileSync('mkdir', ['-p', dataDir, repoDir]);
  runGit(repoDir, ['init', '-b', 'main']);
  writeFileSync(join(repoDir, 'README.md'), '# hello\n');
  runGit(repoDir, ['add', 'README.md']);
  runGit(repoDir, ['commit', '-m', 'init']);

  const store = new Store(dataDir);
  let busyPath: string | null = null;
  const closedPaths: string[] = [];
  const worktrees = new DevelopmentWorktrees(store, dataDir, {
    inUse: (path) => busyPath === path,
    closeDirectory: async (path) => {
      closedPaths.push(path);
    },
    released: () => {},
  });

  const project: Project = {
    id: randomUUID(),
    name: 'demo',
    path: repoDir,
    branch: 'main',
    available: true,
    createdAt: '2026-12-16T00:00:00Z',
  };
  store.put('projects', project);

  return {
    root,
    repoDir,
    store,
    worktrees,
    project,
    closedPaths,
    setBusyPath: (p: string | null) => {
      busyPath = p;
    },
    cleanup: () => {
      store.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test('rejects removing main project worktree and resolves project/external locations safely', async () => {
  const fx = createFixture();
  try {
    await assert.rejects(
      () => fx.worktrees.remove(fx.project, fx.project.id, { requestId: randomUUID() }),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'GIT_WORKTREE_PROTECTED' &&
        error.status === 400,
    );

    const projectLoc = await fx.worktrees.resolveLocation(fx.project, fx.project.id);
    assert.equal(projectLoc, fx.repoDir);

    const extPath = join(fx.root, 'ext-wt');
    runGit(fx.repoDir, ['worktree', 'add', '-b', 'feat/ext-loc', extPath]);
    const extId = 'external-' + fingerprint(extPath);
    const extLoc = await fx.worktrees.resolveLocation(fx.project, extId);
    assert.equal(extLoc, extPath);

    await assert.rejects(
      () => fx.worktrees.resolveLocation(fx.project, 'external-' + '0'.repeat(64)),
      (error: unknown) =>
        error instanceof AppError && error.code === 'GIT_WORKTREE_MISSING' && error.status === 404,
    );
  } finally {
    fx.cleanup();
  }
});

test('external worktree: blocks locked/busy, requires force on dirty, and keeps branch deletion safe (-d)', async () => {
  const fx = createFixture();
  try {
    const extPath = join(fx.root, 'ext-dirty');
    runGit(fx.repoDir, ['worktree', 'add', '-b', 'feat/unmerged-ext', extPath]);
    // Add an unmerged commit on feat/unmerged-ext
    writeFileSync(join(extPath, 'committed.txt'), 'unmerged commit\n');
    runGit(extPath, ['add', 'committed.txt']);
    runGit(extPath, ['commit', '-m', 'unmerged change']);
    // Also add an untracked file to make it dirty
    writeFileSync(join(extPath, 'scratch.tmp'), 'dirty\n');

    const extId = 'external-' + fingerprint(extPath);

    // 1. Locked worktree is blocked
    runGit(fx.repoDir, ['worktree', 'lock', extPath]);
    await assert.rejects(
      () => fx.worktrees.remove(fx.project, extId, { requestId: randomUUID(), force: true }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'GIT_WORKTREE_LOCKED' && error.status === 409,
    );
    runGit(fx.repoDir, ['worktree', 'unlock', extPath]);

    // 2. Busy worktree is blocked
    fx.setBusyPath(extPath);
    await assert.rejects(
      () => fx.worktrees.remove(fx.project, extId, { requestId: randomUUID(), force: true }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'GIT_DIRECTORY_BUSY' && error.status === 409,
    );
    fx.setBusyPath(null);

    // 3. Dirty worktree without force -> 409 WORKTREE_DIRTY
    await assert.rejects(
      () => fx.worktrees.remove(fx.project, extId, { requestId: randomUUID(), force: false }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'GIT_WORKTREE_DIRTY' && error.status === 409,
    );

    // 4. Force remove with deleteBranch: true -> removes worktree, but unmerged branch is KEPT via safe -d
    const res = await fx.worktrees.remove(fx.project, extId, {
      requestId: randomUUID(),
      force: true,
      deleteBranch: true,
    });
    assert.equal(res.action, 'removed');
    assert.equal(res.removedWorktreeId, extId);
    assert.equal(existsSync(extPath), false);
    assert.equal(res.deletedBranch, null);
    assert.ok(res.branchDeleteError);
    const branches = runGit(fx.repoDir, ['branch', '--list', 'feat/unmerged-ext']);
    assert.ok(branches.includes('feat/unmerged-ext'));
  } finally {
    fx.cleanup();
  }
});

test('managed worktree: overview reports metadata, reclaim rejects unarchived with distinct code, and unbind_remove cleans sessions + DB + merged branch', async () => {
  const fx = createFixture();
  try {
    const preview = await fx.worktrees.preview(fx.project, {
      requestId: randomUUID(),
      mode: 'linked',
      branch: 'feat/managed-done',
      base: { kind: 'head' },
    });
    const session = await fx.worktrees.create(fx.project, {
      requestId: randomUUID(),
      mode: 'linked',
      branch: 'feat/managed-done',
      base: { kind: 'head' },
      expectedOid: preview.oid,
    });
    // Set an sdkSessionId so we can verify unbind_remove clears it
    fx.store.update('sessions', session.id, { sdkSessionId: 'sdk-123' });

    const git = await LocalGit.open(fx.repoDir);
    const ov = await fx.worktrees.overview(fx.project, git);
    const managedWt = ov.worktrees.find((w) => w.scope === 'managed');
    assert.ok(managedWt);
    assert.equal(managedWt.sessionCount, 1);
    assert.equal(managedWt.allSessionsArchived, false);
    assert.equal(managedWt.branchMerged, true);

    // 1. reclaim with unarchived session -> WORKTREE_SESSIONS_UNARCHIVED
    await assert.rejects(
      () =>
        fx.worktrees.remove(fx.project, managedWt.id, {
          requestId: randomUUID(),
          mode: 'reclaim',
        }),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'GIT_WORKTREE_SESSIONS_UNARCHIVED' &&
        error.status === 409,
    );

    // 2. reclaim with deleteBranch -> 400 INVALID_MODE
    await assert.rejects(
      () =>
        fx.worktrees.remove(fx.project, managedWt.id, {
          requestId: randomUUID(),
          mode: 'reclaim',
          deleteBranch: true,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'GIT_INVALID_MODE' && error.status === 400,
    );

    // 3. unbind_remove with deleteBranch -> unbinds session, clears sdkSessionId, deletes worktree DB row + dir + merged branch
    const res = await fx.worktrees.remove(fx.project, managedWt.id, {
      requestId: randomUUID(),
      mode: 'unbind_remove',
      deleteBranch: true,
    });
    assert.equal(res.action, 'removed');
    assert.deepEqual(res.unboundSessionIds, [session.id]);
    assert.equal(res.deletedBranch, 'feat/managed-done');
    assert.equal(res.branchDeleteError, undefined);
    assert.equal(existsSync(managedWt.path), false);
    assert.equal(fx.store.gitWorktrees.byId(managedWt.id), undefined);
    assert.equal(fx.store.gitWorktrees.forSession(session.id), undefined);
    const updatedSession: Session = fx.store.get('sessions', session.id);
    assert.equal(updatedSession.sdkSessionId, null);
    const remainingBranches = runGit(fx.repoDir, ['branch', '--list', 'feat/managed-done']);
    assert.equal(remainingBranches, '');
  } finally {
    fx.cleanup();
  }
});

test('branchMerged uses default branch rather than main worktree HEAD', async () => {
  const fx = createFixture();
  try {
    // Create an unmerged commit on a side branch and switch main worktree HEAD to it
    runGit(fx.repoDir, ['checkout', '-b', 'feat/temp-main-head']);
    writeFileSync(join(fx.repoDir, 'temp.txt'), 'temp\n');
    runGit(fx.repoDir, ['add', 'temp.txt']);
    runGit(fx.repoDir, ['commit', '-m', 'temp on main worktree']);

    const preview = await fx.worktrees.preview(fx.project, {
      requestId: randomUUID(),
      mode: 'linked',
      branch: 'feat/branched-from-temp',
      base: { kind: 'head' },
    });
    await fx.worktrees.create(fx.project, {
      requestId: randomUUID(),
      mode: 'linked',
      branch: 'feat/branched-from-temp',
      base: { kind: 'head' },
      expectedOid: preview.oid,
    });

    const git = await LocalGit.open(fx.repoDir);
    const ov = await fx.worktrees.overview(fx.project, git);
    const managedWt = ov.worktrees.find((w) => w.branch === 'feat/branched-from-temp');
    assert.ok(managedWt);
    // Even though it matches main worktree's current HEAD (feat/temp-main-head), it is NOT merged into `main`!
    assert.equal(managedWt.branchMerged, false);
  } finally {
    fx.cleanup();
  }
});
