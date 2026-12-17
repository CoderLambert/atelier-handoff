/**
 * @file 验证工作树目录定位、安全删除（managed/external）、会话解绑与分支合并判定。
 * @implementation 覆盖主工作树保护、锁与占用拦截、未归档 reclaim 独立错误码、脏目录强删与安全删分支解耦、崩溃安全解绑与快照清理。
 * @updated 2026-12-16T17:44:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import { gitWorktreeIdParam } from '#shared/git/git-workbench.js';
import { parseUpstreamTrack, readMergedLocalBranches } from '#server/modules/git/git-reader.js';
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

test('reclaim mode: enforces lock/busy/ignored 409 errors, succeeds when clean, and unbind_remove cleans snapshot ref', async () => {
  const fx = createFixture();
  try {
    const preview = await fx.worktrees.preview(fx.project, {
      requestId: randomUUID(),
      mode: 'linked',
      branch: 'feat/reclaim-audit',
      base: { kind: 'head' },
    });
    const session = await fx.worktrees.create(fx.project, {
      requestId: randomUUID(),
      mode: 'linked',
      branch: 'feat/reclaim-audit',
      base: { kind: 'head' },
      expectedOid: preview.oid,
    });
    const git = await LocalGit.open(fx.repoDir);
    const ov1 = await fx.worktrees.overview(fx.project, git);
    const wt = ov1.worktrees.find((w) => w.branch === 'feat/reclaim-audit');
    assert.ok(wt);

    // Add a second archived session to verify unarchivedSessionCount counts accurately (1 active + 1 archived)
    const archivedSessionId = randomUUID();
    fx.store.put('sessions', {
      ...session,
      id: archivedSessionId,
      title: 'Archived Peer',
      status: 'archived',
    });
    fx.store.gitWorktrees.bind(archivedSessionId, wt.id);

    const ovMixed = await fx.worktrees.overview(fx.project, git);
    const wtMixed = ovMixed.worktrees.find((w) => w.id === wt.id);
    assert.equal(wtMixed?.sessionCount, 2);
    assert.equal(wtMixed?.unarchivedSessionCount, 1);
    assert.equal(wtMixed?.allSessionsArchived, false);

    // Archive the remaining active session so reclaim is eligible
    fx.store.update('sessions', session.id, { status: 'archived' });

    // 1. Locked worktree -> 409 GIT_WORKTREE_LOCKED (not silent 200)
    runGit(fx.repoDir, ['worktree', 'lock', wt.path]);
    await assert.rejects(
      () =>
        fx.worktrees.remove(fx.project, wt.id, {
          requestId: randomUUID(),
          mode: 'reclaim',
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'GIT_WORKTREE_LOCKED' && error.status === 409,
    );
    runGit(fx.repoDir, ['worktree', 'unlock', wt.path]);

    // 2. Busy directory -> 409 GIT_DIRECTORY_BUSY (not silent 200)
    fx.setBusyPath(wt.path);
    await assert.rejects(
      () =>
        fx.worktrees.remove(fx.project, wt.id, {
          requestId: randomUUID(),
          mode: 'reclaim',
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'GIT_DIRECTORY_BUSY' && error.status === 409,
    );
    fx.setBusyPath(null);

    // 3. Unmarked ignored file -> reclaim fails and throws 409 GIT_IGNORED_FILES (not silent 200)
    writeFileSync(join(wt.path, '.gitignore'), 'secret.local\n');
    writeFileSync(join(wt.path, 'secret.local'), 'do-not-lose\n');
    await assert.rejects(
      () =>
        fx.worktrees.remove(fx.project, wt.id, {
          requestId: randomUUID(),
          mode: 'reclaim',
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'GIT_IGNORED_FILES' && error.status === 409,
    );
    assert.equal(existsSync(wt.path), true);

    // 4. Clean up ignored file -> reclaim succeeds and transitions to snapshotted
    unlinkSync(join(wt.path, 'secret.local'));
    unlinkSync(join(wt.path, '.gitignore'));
    const reclaimed = await fx.worktrees.remove(fx.project, wt.id, {
      requestId: randomUUID(),
      mode: 'reclaim',
    });
    assert.equal(reclaimed.action, 'reclaimed');
    assert.equal(existsSync(wt.path), false);
    const snapRow = fx.store.gitWorktrees.byId(wt.id);
    assert.ok(snapRow?.snapshotId);
    const snapRef = 'refs/atelier/snapshots/' + snapRow.snapshotId;
    assert.ok(runGit(fx.repoDir, ['show-ref', snapRef]).includes(snapRef));

    // 5. unbind_remove on snapshotted worktree cleans up DB row and snapshot ref
    const removed = await fx.worktrees.remove(fx.project, wt.id, {
      requestId: randomUUID(),
      mode: 'unbind_remove',
    });
    assert.equal(removed.action, 'removed');
    assert.equal(fx.store.gitWorktrees.byId(wt.id), undefined);
    assert.equal(runGit(fx.repoDir, ['for-each-ref', snapRef]), '');
  } finally {
    fx.cleanup();
  }
});

test('managed unbind_remove on detached HEAD does not delete stale DB branch', async () => {
  const fx = createFixture();
  try {
    const preview = await fx.worktrees.preview(fx.project, {
      requestId: randomUUID(),
      mode: 'linked',
      branch: 'feat/detached-guard',
      base: { kind: 'head' },
    });
    await fx.worktrees.create(fx.project, {
      requestId: randomUUID(),
      mode: 'linked',
      branch: 'feat/detached-guard',
      base: { kind: 'head' },
      expectedOid: preview.oid,
    });
    const git = await LocalGit.open(fx.repoDir);
    const ov = await fx.worktrees.overview(fx.project, git);
    const wt = ov.worktrees.find((w) => w.branch === 'feat/detached-guard');
    assert.ok(wt);

    // Detach HEAD inside the managed worktree while DB still records feat/detached-guard
    runGit(wt.path, ['checkout', '--detach', 'HEAD']);

    const res = await fx.worktrees.remove(fx.project, wt.id, {
      requestId: randomUUID(),
      mode: 'unbind_remove',
      deleteBranch: true,
    });
    assert.equal(res.action, 'removed');
    assert.equal(res.deletedBranch, null);
    assert.equal(
      runGit(fx.repoDir, ['branch', '--list', 'feat/detached-guard']),
      'feat/detached-guard',
    );
  } finally {
    fx.cleanup();
  }
});

test('readMergedLocalBranches unions origin/HEAD with local default and probes origin/main fallback', async () => {
  const fx = createFixture();
  try {
    // Create a branch ahead of local main, and point refs/remotes/origin/main to it (simulating merged on remote before local pull)
    runGit(fx.repoDir, ['checkout', '-b', 'feat/merged-remote']);
    writeFileSync(join(fx.repoDir, 'remote.txt'), 'merged on remote\n');
    runGit(fx.repoDir, ['add', 'remote.txt']);
    runGit(fx.repoDir, ['commit', '-m', 'remote merged commit']);
    const remoteTip = runGit(fx.repoDir, ['rev-parse', 'HEAD']);
    runGit(fx.repoDir, ['checkout', 'main']);
    runGit(fx.repoDir, ['update-ref', 'refs/remotes/origin/main', remoteTip]);

    const git = await LocalGit.open(fx.repoDir);
    // Case A: without origin/HEAD, fallback probes refs/remotes/origin/main
    const mergedWithoutOriginHead = await readMergedLocalBranches(git);
    assert.equal(mergedWithoutOriginHead.has('feat/merged-remote'), true);

    // Case B: with origin/HEAD pointing to origin/main
    runGit(fx.repoDir, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main']);
    const mergedWithOriginHead = await readMergedLocalBranches(git);
    assert.equal(mergedWithOriginHead.has('feat/merged-remote'), true);

    // Verify external worktree ID format acceptance in shared schema
    assert.equal(gitWorktreeIdParam.safeParse('external-' + 'a'.repeat(64)).success, true);
    assert.equal(gitWorktreeIdParam.safeParse('/etc/passwd').success, false);
  } finally {
    fx.cleanup();
  }
});

test('parseUpstreamTrack parses ahead/behind counts and ignores missing or gone upstreams', () => {
  assert.deepEqual(parseUpstreamTrack('', ''), {});
  assert.deepEqual(parseUpstreamTrack('origin/main', ''), { ahead: 0, behind: 0 });
  assert.deepEqual(parseUpstreamTrack('origin/feat', '[ahead 2]'), { ahead: 2, behind: 0 });
  assert.deepEqual(parseUpstreamTrack('origin/feat', '[behind 3]'), { ahead: 0, behind: 3 });
  assert.deepEqual(parseUpstreamTrack('origin/feat', '[ahead 2, behind 1]'), {
    ahead: 2,
    behind: 1,
  });
  assert.deepEqual(parseUpstreamTrack('origin/feat', '[gone]'), {});
});

test('overview marks merged and ahead flags on local branches while avoiding false positives', async () => {
  const fx = createFixture();
  try {
    // 1. Create a feature branch, commit, and merge back into main with --no-ff (strict ancestor)
    runGit(fx.repoDir, ['checkout', '-b', 'feat/merged-work']);
    writeFileSync(join(fx.repoDir, 'merged.txt'), 'done\n');
    runGit(fx.repoDir, ['add', 'merged.txt']);
    runGit(fx.repoDir, ['commit', '-m', 'feat merged work']);
    runGit(fx.repoDir, ['checkout', 'main']);
    runGit(fx.repoDir, ['merge', '--no-ff', 'feat/merged-work', '-m', 'merge feat/merged-work']);
    // Create a tag with the exact same name as the merged branch to verify strip=2 avoids heads/ ambiguity
    runGit(fx.repoDir, ['tag', 'feat/merged-work', 'feat/merged-work']);

    // 2. Create a freshly branched empty branch pointing at main's exact OID (must NOT be flagged merged)
    runGit(fx.repoDir, ['branch', 'feat/fresh-empty', 'main']);

    // 3. Create an unmerged branch with an upstream tracking ref 2 commits behind
    runGit(fx.repoDir, ['checkout', '-b', 'feat/ahead-work']);
    const upstreamBase = runGit(fx.repoDir, ['rev-parse', 'HEAD']);
    runGit(fx.repoDir, ['remote', 'add', 'origin', 'https://example.invalid/repo.git']);
    runGit(fx.repoDir, ['update-ref', 'refs/remotes/origin/feat/ahead-work', upstreamBase]);
    runGit(fx.repoDir, ['config', 'branch.feat/ahead-work.remote', 'origin']);
    runGit(fx.repoDir, ['config', 'branch.feat/ahead-work.merge', 'refs/heads/feat/ahead-work']);
    writeFileSync(join(fx.repoDir, 'ahead1.txt'), '1\n');
    runGit(fx.repoDir, ['add', 'ahead1.txt']);
    runGit(fx.repoDir, ['commit', '-m', 'ahead 1']);
    writeFileSync(join(fx.repoDir, 'ahead2.txt'), '2\n');
    runGit(fx.repoDir, ['add', 'ahead2.txt']);
    runGit(fx.repoDir, ['commit', '-m', 'ahead 2']);
    runGit(fx.repoDir, ['checkout', 'main']);

    const git = await LocalGit.open(fx.repoDir);
    const overview = await fx.worktrees.overview(fx.project, git);
    const byLocalName = new Map(
      overview.branches.filter((b) => b.kind === 'local').map((b) => [b.name, b]),
    );

    assert.equal(byLocalName.get('main')?.merged, undefined);
    assert.equal(byLocalName.get('feat/fresh-empty')?.merged, undefined);
    assert.equal(byLocalName.get('feat/merged-work')?.merged, true);
    assert.equal(byLocalName.get('feat/ahead-work')?.merged, undefined);
    assert.equal(byLocalName.get('feat/ahead-work')?.ahead, 2);
    assert.equal(byLocalName.get('feat/ahead-work')?.behind, 0);

    const remoteBranch = overview.branches.find(
      (b) => b.kind === 'remote' && b.name === 'origin/feat/ahead-work',
    );
    assert.ok(remoteBranch);
    assert.equal(remoteBranch.merged, undefined);
    assert.equal(remoteBranch.ahead, undefined);
    assert.equal(remoteBranch.behind, undefined);
  } finally {
    fx.cleanup();
  }
});
