/**
 * @file 测试桌面端 Git 执行服务及基础操作。
 * @implementation 使用真实临时仓库验证 Git 操作，覆盖引用碰撞、双向分支合并、跨工作树合并、无变更、目标变更、冲突恢复与非仓库目录的类型化错误。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { describe } from 'node:test';
import { gitMergeRequestSchema } from '../../shared/desktop/git.js';
import {
  getGitCommitStats,
  getGitRepoStatus,
  getGitRepoStatusOrNull,
  NotAGitRepositoryError,
  gitAbortOp,
  gitAmendCommit,
  gitCheckoutBranch,
  gitCherryPick,
  gitContinueOp,
  gitCreateBranch,
  gitDeleteBranch,
  gitDeleteRemoteBranch,
  gitFetch,
  gitMergeBranch,
  gitPull,
  gitPush,
  gitRenameBranch,
  gitReset,
  gitRevert,
  gitStashList,
  gitStashPop,
  gitStashPush,
} from '../../desktop/host/git/service.mjs';

function createTestRepo(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-git-test-'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Atelier Tester'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'tester@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: dir });
  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

describe('桌面端 Git 基础 IPC 能力', () => {
  test('仓库状态检测与提交统计接口', async () => {
    const { dir, cleanup } = createTestRepo();
    try {
      // 1. 初始空提交前
      const statusInitial = await getGitRepoStatus(dir);
      assert.equal(statusInitial.currentBranch, 'main');
      assert.equal(statusInitial.repoState, 'NORMAL');
      assert.equal(statusInitial.isDirty, false);
      assert.equal(statusInitial.upstream, null);
      assert.equal(statusInitial.ahead, 0);
      assert.equal(statusInitial.behind, 0);
      assert.deepEqual(statusInitial.conflictFiles, []);

      // 2. 写入文件并提交
      writeFileSync(join(dir, 'file1.txt'), 'line 1\nline 2\nline 3\n');
      const statusDirty = await getGitRepoStatus(dir);
      assert.equal(statusDirty.isDirty, true);

      execFileSync('git', ['add', 'file1.txt'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'feat: initial commit\n\nLong body content here.'], {
        cwd: dir,
      });

      const headHash = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: dir,
        encoding: 'utf8',
      }).trim();
      const stats = await getGitCommitStats(dir, headHash);
      assert.equal(stats.hash, headHash);
      assert.ok(stats.body.includes('feat: initial commit'));
      assert.ok(stats.body.includes('Long body content here.'));
      assert.equal(stats.filesChanged, 1);
      assert.equal(stats.insertions, 3);
      assert.equal(stats.deletions, 0);

      // 3. DETACHED HEAD 状态检测
      execFileSync('git', ['checkout', '--detach', headHash], { cwd: dir });
      const statusDetached = await getGitRepoStatus(dir);
      assert.equal(statusDetached.repoState, 'DETACHED');
      assert.ok(statusDetached.currentBranch.length > 0);

      // 切回 main
      await gitCheckoutBranch(dir, 'main');
      const statusBack = await getGitRepoStatus(dir);
      assert.equal(statusBack.repoState, 'NORMAL');
      assert.equal(statusBack.currentBranch, 'main');
    } finally {
      cleanup();
    }
  });

  test('分支生命周期管理（创建、切换、自动暂存、重命名、删除、合并）', async () => {
    const { dir, cleanup } = createTestRepo();
    try {
      writeFileSync(join(dir, 'base.txt'), 'base\n');
      execFileSync('git', ['add', 'base.txt'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'initial'], { cwd: dir });

      // 1. 创建分支
      const createRes = await gitCreateBranch(dir, 'feature-1');
      assert.equal(createRes.success, true);

      // 2. 自动暂存切换分支
      writeFileSync(join(dir, 'base.txt'), 'base modified in main\n');
      const checkoutAutoStash = await gitCheckoutBranch(dir, 'feature-1', true);
      assert.equal(checkoutAutoStash.success, true);
      const statusFeat = await getGitRepoStatus(dir);
      assert.equal(statusFeat.currentBranch, 'feature-1');
      // 改动被正确带到 feature-1
      assert.equal(statusFeat.isDirty, true);

      // 提交改动
      execFileSync('git', ['commit', '-am', 'feature change'], { cwd: dir });

      // 3. 重命名分支
      const renameRes = await gitRenameBranch(dir, 'feature-1', 'feature-renamed');
      assert.equal(renameRes.success, true);
      const statusRenamed = await getGitRepoStatus(dir);
      assert.equal(statusRenamed.currentBranch, 'feature-renamed');

      // 切回 main 并合并
      await gitCheckoutBranch(dir, 'main');
      const mergeRes = await gitMergeBranch({
        cwd: dir,
        source: { kind: 'local', name: 'feature-renamed' },
        targetBranch: 'main',
      });
      assert.equal(mergeRes.status, 'merged');

      // 4. 删除分支
      const delRes = await gitDeleteBranch(dir, 'feature-renamed', false);
      assert.equal(delRes.success, true);
    } finally {
      cleanup();
    }
  });

  test('精确合并选中的本地或远端分支，核对目标分支和无变更结果', async () => {
    const { dir, cleanup } = createTestRepo();
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
    try {
      git('commit', '--allow-empty', '-m', 'main base');
      const base = git('rev-parse', 'HEAD');
      const remote = 'origin/feature';
      const local = `remotes/${remote}`;
      git('update-ref', `refs/remotes/${remote}`, base);
      git('switch', '-c', local);
      writeFileSync(join(dir, 'feature.txt'), 'local feature\n');
      git('add', 'feature.txt');
      git('commit', '-m', 'local feature');
      const feature = git('rev-parse', 'HEAD');
      git('switch', 'main');

      const request = {
        cwd: dir,
        source: { kind: 'local' as const, name: local },
        targetBranch: 'main',
      };
      const remoteResult = await gitMergeBranch({
        ...request,
        source: { kind: 'remote', name: remote },
      });
      assert.equal(remoteResult.status, 'upToDate');
      const stale = await gitMergeBranch({ ...request, targetBranch: local });
      assert.equal(stale.status, 'targetChanged');
      const missing = await gitMergeBranch({
        ...request,
        source: { kind: 'local', name: 'missing' },
      });
      assert.equal(missing.status, 'failed');
      assert.equal(git('rev-parse', 'HEAD'), base);

      assert.equal((await gitMergeBranch(request)).status, 'merged');
      assert.equal(git('rev-parse', 'refs/heads/main'), feature);
      assert.equal(git('show', 'HEAD:feature.txt'), 'local feature');
      assert.equal((await gitMergeBranch(request)).status, 'upToDate');
    } finally {
      cleanup();
    }
  });

  test('提交与储藏操作接口（reset, revert, cherry-pick, amend, stash）', async () => {
    const { dir, cleanup } = createTestRepo();
    try {
      writeFileSync(join(dir, 'f.txt'), 'v1\n');
      execFileSync('git', ['add', 'f.txt'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'commit 1'], { cwd: dir });
      const c1Hash = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: dir,
        encoding: 'utf8',
      }).trim();

      writeFileSync(join(dir, 'f.txt'), 'v2\n');
      execFileSync('git', ['commit', '-am', 'commit 2'], { cwd: dir });

      // 1. amendCommit
      const amendRes = await gitAmendCommit(dir, 'commit 2 amended');
      assert.equal(amendRes.success, true);
      const statsAmend = await getGitCommitStats(dir, 'HEAD');
      assert.equal(statsAmend.body, 'commit 2 amended');

      // 2. revert
      writeFileSync(join(dir, 'to_revert.txt'), 'revert me\n');
      execFileSync('git', ['add', 'to_revert.txt'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'commit to revert'], { cwd: dir });
      const revertRes = await gitRevert(dir, 'HEAD');
      assert.equal(revertRes.success, true);

      // 3. reset soft 回到 c1 (此时 HEAD 领先于 c1，包含 commit 2 与 revert commit)
      const resetSoft = await gitReset(dir, c1Hash, 'soft');
      assert.equal(resetSoft.success, true);
      const statusAfterSoft = await getGitRepoStatus(dir);
      assert.equal(statusAfterSoft.isDirty, true);

      // 4. reset hard 回到 c1
      const resetHard = await gitReset(dir, c1Hash, 'hard');
      assert.equal(resetHard.success, true);
      const statusAfterHard = await getGitRepoStatus(dir);
      assert.equal(statusAfterHard.isDirty, false);

      // 5. cherry-pick
      // 在新分支加一个提交
      await gitCreateBranch(dir, 'side');
      await gitCheckoutBranch(dir, 'side');
      writeFileSync(join(dir, 'side.txt'), 'side content\n');
      execFileSync('git', ['add', 'side.txt'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'side commit'], { cwd: dir });
      const sideHash = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: dir,
        encoding: 'utf8',
      }).trim();

      await gitCheckoutBranch(dir, 'main');
      const cpRes = await gitCherryPick(dir, sideHash);
      assert.equal(cpRes.success, true);
      const statusAfterCp = await getGitRepoStatus(dir);
      assert.equal(statusAfterCp.isDirty, false);

      // 6. 储藏操作 (stashPush, stashList, stashApply, stashPop, stashDrop)
      writeFileSync(join(dir, 'f.txt'), 'stash test change\n');
      const pushStash = await gitStashPush(dir, 'my test stash');
      assert.equal(pushStash.success, true);
      assert.equal((await getGitRepoStatus(dir)).isDirty, false);

      const stashes = await gitStashList(dir);
      assert.equal(stashes.length, 1);
      assert.ok(stashes[0]?.message.includes('my test stash'));

      const popStash = await gitStashPop(dir, 0);
      assert.equal(popStash.success, true);
      assert.equal((await getGitRepoStatus(dir)).isDirty, true);
    } finally {
      cleanup();
    }
  });

  test('冲突状态检测与中止/继续（MERGING, REBASING, abortOp, continueOp）', async () => {
    const { dir, cleanup } = createTestRepo();
    try {
      writeFileSync(join(dir, 'shared.txt'), 'line 1\n');
      execFileSync('git', ['add', 'shared.txt'], { cwd: dir });
      execFileSync('git', ['commit', '-m', 'c1'], { cwd: dir });

      await gitCreateBranch(dir, 'conflict-branch');

      // main 修改 shared.txt
      writeFileSync(join(dir, 'shared.txt'), 'main line\n');
      execFileSync('git', ['commit', '-am', 'main change'], { cwd: dir });

      // conflict-branch 修改 shared.txt
      await gitCheckoutBranch(dir, 'conflict-branch');
      writeFileSync(join(dir, 'shared.txt'), 'branch line\n');
      execFileSync('git', ['commit', '-am', 'branch change'], { cwd: dir });

      // 触发合并冲突
      const merge = {
        cwd: dir,
        source: { kind: 'local' as const, name: 'main' },
        targetBranch: 'conflict-branch',
      };
      const mergeRes = await gitMergeBranch(merge);
      assert.equal(mergeRes.status, 'failed');

      // 状态应为 MERGING 且包含冲突文件
      const mergeStatus = await getGitRepoStatus(dir);
      assert.equal(mergeStatus.repoState, 'MERGING');
      assert.ok(mergeStatus.conflictFiles.includes('shared.txt'));

      // 中止合并
      const abortRes = await gitAbortOp(dir);
      assert.equal(abortRes.success, true);

      const statusAfterAbort = await getGitRepoStatus(dir);
      assert.equal(statusAfterAbort.repoState, 'NORMAL');
      assert.deepEqual(statusAfterAbort.conflictFiles, []);

      // 再次制造冲突并解决后调用 continueOp
      await gitMergeBranch(merge);
      assert.equal((await getGitRepoStatus(dir)).repoState, 'MERGING');

      // 解决冲突并暂存
      writeFileSync(join(dir, 'shared.txt'), 'resolved line\n');
      execFileSync('git', ['add', 'shared.txt'], { cwd: dir });

      const continueRes = await gitContinueOp(dir);
      assert.equal(continueRes.success, true);
      assert.equal((await getGitRepoStatus(dir)).repoState, 'NORMAL');
    } finally {
      cleanup();
    }
  });

  test('远端同步接口（fetch, pull, push 及 upstream/ahead/behind 计数）', async () => {
    const remote = createTestRepo();
    const local = createTestRepo();
    try {
      writeFileSync(join(remote.dir, 'r.txt'), 'remote 1\n');
      execFileSync('git', ['add', 'r.txt'], { cwd: remote.dir });
      execFileSync('git', ['commit', '-m', 'remote c1'], { cwd: remote.dir });

      // 将 remote 作为 local 的 origin
      execFileSync('git', ['remote', 'add', 'origin', remote.dir], { cwd: local.dir });
      const fetchRes = await gitFetch(local.dir, { remote: 'origin' });
      assert.equal(fetchRes.success, true);

      // reset local main to origin/main and set upstream
      execFileSync('git', ['reset', '--hard', 'origin/main'], { cwd: local.dir });
      execFileSync('git', ['branch', '--set-upstream-to=origin/main', 'main'], { cwd: local.dir });

      const statusSynced = await getGitRepoStatus(local.dir);
      assert.equal(statusSynced.upstream, 'origin/main');
      assert.equal(statusSynced.ahead, 0);
      assert.equal(statusSynced.behind, 0);

      // local 前进 1 个提交
      writeFileSync(join(local.dir, 'l.txt'), 'local\n');
      execFileSync('git', ['add', 'l.txt'], { cwd: local.dir });
      execFileSync('git', ['commit', '-m', 'local commit'], { cwd: local.dir });

      const statusAhead = await getGitRepoStatus(local.dir);
      assert.equal(statusAhead.ahead, 1);
      assert.equal(statusAhead.behind, 0);

      // push 到远端
      // 先让 remote 允许推送到当前检出分支（测试用）
      execFileSync('git', ['config', 'receive.denyCurrentBranch', 'ignore'], { cwd: remote.dir });
      const pushRes = await gitPush(local.dir, { remote: 'origin', branch: 'main' });
      assert.equal(pushRes.success, true);

      const statusAfterPush = await getGitRepoStatus(local.dir);
      assert.equal(statusAfterPush.ahead, 0);

      // pull 测试
      const pullRes = await gitPull(local.dir, { rebase: true });
      assert.equal(pullRes.success, true);
    } finally {
      remote.cleanup();
      local.cleanup();
    }
  });

  test('异常处理：执行失败捕获 stderr 且不崩溃', async () => {
    // 传入非 Git 目录
    const tempDir = mkdtempSync(join(tmpdir(), 'atelier-non-git-'));
    try {
      await assert.rejects(
        async () => {
          await getGitRepoStatus(tempDir);
        },
        (error: Error) => {
          // IPC 层据此类型错误把非仓库目录归一为 null，而非抛出处理器异常。
          assert.ok(error instanceof NotAGitRepositoryError);
          assert.ok(
            error.message.includes('git') || error.message.includes('Not a git repository'),
          );
          return true;
        },
      );

      // IPC 归一入口对非 Git 目录返回 null
      assert.equal(await getGitRepoStatusOrNull(tempDir), null);

      // 真实执行失败（如目录不存在）不应被吞成 NotAGitRepositoryError / null
      const missingDir = join(tempDir, 'does-not-exist');
      await assert.rejects(
        async () => {
          await getGitRepoStatus(missingDir);
        },
        (error: Error) => {
          assert.equal(error instanceof NotAGitRepositoryError, false);
          return true;
        },
      );
      await assert.rejects(async () => {
        await getGitRepoStatusOrNull(missingDir);
      });

      // 删除不存在的分支
      const { dir, cleanup } = createTestRepo();
      try {
        const delRes = await gitDeleteBranch(dir, 'non-existent-branch-xyz');
        assert.equal(delRes.success, false);
        assert.ok(delRes.stderr.length > 0);
      } finally {
        cleanup();
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

test('remote branch deletion checks the reviewed OID and preserves local branches', async () => {
  const { dir, cleanup } = createTestRepo();
  try {
    const run = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: dir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    const bare = join(dir, 'remote.git');
    run('init', '--bare', bare);
    run('remote', 'add', 'upstream', bare);
    run('commit', '--allow-empty', '-m', 'initial');
    run('branch', 'topic/nested');
    run('push', 'upstream', 'main', 'topic/nested');
    const request = {
      cwd: dir,
      trackingName: 'upstream/topic/nested',
      expectedOid: run('rev-parse', 'HEAD'),
    };
    run('commit', '--allow-empty', '-m', 'new');
    const next = run('rev-parse', 'HEAD');
    run('--git-dir', bare, 'fetch', dir, next);
    run('--git-dir', bare, 'update-ref', 'refs/heads/topic/nested', next);
    assert.equal((await gitDeleteRemoteBranch(request)).success, false);
    assert.equal(run('--git-dir', bare, 'rev-parse', 'refs/heads/topic/nested'), next);
    assert.equal((await gitFetch(dir)).success, true);
    const result = await gitDeleteRemoteBranch({ ...request, expectedOid: next });
    assert.equal(result.success, true, result.stderr);
    assert.equal(
      run('--git-dir', bare, 'for-each-ref', '--format=%(refname)', 'refs/heads/topic/nested'),
      '',
    );
    assert.equal(
      run('for-each-ref', '--format=%(refname)', 'refs/remotes/upstream/topic/nested'),
      '',
    );
    assert.equal(run('rev-parse', 'refs/heads/topic/nested'), request.expectedOid);
    run('push', 'upstream', 'HEAD:obsolete');
    run('--git-dir', bare, 'update-ref', '-d', 'refs/heads/obsolete');
    run('tag', 'local-only');
    run('config', 'fetch.pruneTags', 'true');
    assert.equal((await gitFetch(dir)).success, true);
    assert.equal(run('for-each-ref', '--format=%(refname)', 'refs/remotes/upstream/obsolete'), '');
    assert.equal(run('tag', '--list', 'local-only'), 'local-only');
  } finally {
    cleanup();
  }
});

describe('将当前分支快速合并到目标本地分支（currentIntoTarget）', () => {
  test('校验 currentIntoTarget 请求契约约束', () => {
    assert.equal(
      gitMergeRequestSchema.safeParse({
        cwd: '/tmp/repo',
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'feat/a' },
        targetBranch: 'main',
      }).success,
      true,
    );
    assert.equal(
      gitMergeRequestSchema.safeParse({
        cwd: '/tmp/repo',
        direction: 'currentIntoTarget',
        source: { kind: 'remote', name: 'origin/feat' },
        targetBranch: 'main',
      }).success,
      false,
    );
    assert.equal(
      gitMergeRequestSchema.safeParse({
        cwd: '/tmp/repo',
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'feat/a' },
        targetBranch: null,
      }).success,
      false,
    );
    assert.equal(
      gitMergeRequestSchema.safeParse({
        cwd: '/tmp/repo',
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'main' },
        targetBranch: 'main',
      }).success,
      false,
    );
  });

  test('支持快进合并与无冲突三方合并，保留当前分支及未提交改动，并拒绝冲突且不污染状态', async () => {
    const { dir, cleanup } = createTestRepo();
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
    try {
      writeFileSync(join(dir, 'shared.txt'), 'base\n');
      git('add', 'shared.txt');
      git('commit', '-m', 'base commit');

      // 在 feat/a 上提交新文件，同时保留未提交改动
      git('switch', '-c', 'feat/a');
      writeFileSync(join(dir, 'feat.txt'), 'from feat a\n');
      git('add', 'feat.txt');
      git('commit', '-m', 'feat a commit');
      const featTip = git('rev-parse', 'HEAD');
      writeFileSync(join(dir, 'wip.txt'), 'uncommitted draft\n');

      // 1. 当前分支漂移校验
      const stale = await gitMergeBranch({
        cwd: dir,
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'other' },
        targetBranch: 'main',
      });
      assert.equal(stale.status, 'targetChanged');

      // 2. 快进合并 feat/a -> main
      const ffRes = await gitMergeBranch({
        cwd: dir,
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'feat/a' },
        targetBranch: 'main',
      });
      assert.equal(ffRes.status, 'merged');
      assert.equal(git('rev-parse', 'refs/heads/main'), featTip);
      assert.equal((await getGitRepoStatus(dir)).currentBranch, 'feat/a');
      assert.equal(readFileSync(join(dir, 'wip.txt'), 'utf8'), 'uncommitted draft\n');

      // 3. 再次合并返回 upToDate
      const upToDateRes = await gitMergeBranch({
        cwd: dir,
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'feat/a' },
        targetBranch: 'main',
      });
      assert.equal(upToDateRes.status, 'upToDate');

      // 4. 分叉无冲突三方合并（先在 main 上制造独立提交）
      git('switch', '-c', 'release');
      writeFileSync(join(dir, 'release.txt'), 'release note\n');
      git('add', 'release.txt');
      git('commit', '-m', 'release commit');
      const releaseBefore = git('rev-parse', 'refs/heads/release');

      git('switch', 'feat/a');
      writeFileSync(join(dir, 'feat2.txt'), 'second feat\n');
      git('add', 'feat2.txt');
      git('commit', '-m', 'feat a second commit');
      const featSecondTip = git('rev-parse', 'HEAD');

      const threeWayRes = await gitMergeBranch({
        cwd: dir,
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'feat/a' },
        targetBranch: 'release',
      });
      assert.equal(threeWayRes.status, 'merged');
      assert.equal((await getGitRepoStatus(dir)).currentBranch, 'feat/a');
      assert.equal(readFileSync(join(dir, 'wip.txt'), 'utf8'), 'uncommitted draft\n');
      const releaseAfter = git('rev-parse', 'refs/heads/release');
      assert.equal(git('rev-parse', `${releaseAfter}^1`), releaseBefore);
      assert.equal(git('rev-parse', `${releaseAfter}^2`), featSecondTip);
      assert.equal(git('show', 'refs/heads/release:release.txt'), 'release note');
      assert.equal(git('show', 'refs/heads/release:feat2.txt'), 'second feat');

      // 5. 分叉冲突合并：返回 conflicts 且不改动任何分支或工作树
      git('switch', '-c', 'conflict-target', 'main');
      writeFileSync(join(dir, 'shared.txt'), 'target edit\n');
      git('commit', '-am', 'target edit');
      const conflictTargetBefore = git('rev-parse', 'refs/heads/conflict-target');

      git('switch', 'feat/a');
      writeFileSync(join(dir, 'shared.txt'), 'source edit\n');
      git('commit', '-am', 'source edit');

      const conflictRes = await gitMergeBranch({
        cwd: dir,
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'feat/a' },
        targetBranch: 'conflict-target',
      });
      assert.equal(conflictRes.status, 'conflicts');
      assert.ok(conflictRes.stderr.includes('shared.txt'));
      assert.equal(git('rev-parse', 'refs/heads/conflict-target'), conflictTargetBefore);
      const statusAfterConflict = await getGitRepoStatus(dir);
      assert.equal(statusAfterConflict.currentBranch, 'feat/a');
      assert.equal(statusAfterConflict.repoState, 'NORMAL');
    } finally {
      cleanup();
    }
  });

  test('遵循 merge.ff=false 与 merge.ff=only 配置', async () => {
    const { dir, cleanup } = createTestRepo();
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
    try {
      writeFileSync(join(dir, 'a.txt'), 'base\n');
      git('add', 'a.txt');
      git('commit', '-m', 'base');
      const mainBase = git('rev-parse', 'refs/heads/main');

      git('switch', '-c', 'feat/no-ff');
      writeFileSync(join(dir, 'b.txt'), 'b\n');
      git('add', 'b.txt');
      git('commit', '-m', 'feat b');
      const featTip = git('rev-parse', 'HEAD');

      git('config', 'merge.ff', 'false');
      const noFfRes = await gitMergeBranch({
        cwd: dir,
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'feat/no-ff' },
        targetBranch: 'main',
      });
      assert.equal(noFfRes.status, 'merged');
      const mainAfter = git('rev-parse', 'refs/heads/main');
      assert.notEqual(mainAfter, featTip);
      assert.equal(git('rev-parse', `${mainAfter}^1`), mainBase);
      assert.equal(git('rev-parse', `${mainAfter}^2`), featTip);

      // 分叉 + merge.ff=only 应失败
      git('switch', '-c', 'diverge', mainBase);
      writeFileSync(join(dir, 'c.txt'), 'c\n');
      git('add', 'c.txt');
      git('commit', '-m', 'c');
      git('config', 'merge.ff', 'only');

      const ffOnlyRes = await gitMergeBranch({
        cwd: dir,
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'diverge' },
        targetBranch: 'main',
      });
      assert.equal(ffOnlyRes.status, 'failed');
      assert.equal(git('rev-parse', 'refs/heads/main'), mainAfter);
    } finally {
      cleanup();
    }
  });

  test('目标分支在另一工作树检出时：洁净可合并并同步工作树、脏工作树返回 targetWorktreeDirty、冲突不污染目标工作树', async () => {
    const { dir, cleanup } = createTestRepo();
    const linkedParent = mkdtempSync(join(tmpdir(), 'atelier-git-wt-'));
    const featWorktree = join(linkedParent, 'feat-wt');
    const gitIn = (cwd: string, ...args: string[]) =>
      execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
    try {
      writeFileSync(join(dir, 'shared.txt'), 'v1\n');
      gitIn(dir, 'add', 'shared.txt');
      gitIn(dir, 'commit', '-m', 'init');

      // 主目录保持检出 main，新建关联工作树检出 feat/wt
      gitIn(dir, 'worktree', 'add', '-b', 'feat/wt', featWorktree, 'main');

      // 1. 目标工作树脏时拒绝合并
      writeFileSync(join(featWorktree, 'new.txt'), 'from wt\n');
      gitIn(featWorktree, 'add', 'new.txt');
      gitIn(featWorktree, 'commit', '-m', 'wt commit');
      writeFileSync(join(dir, 'dirty.txt'), 'dirty\n');

      const dirtyRes = await gitMergeBranch({
        cwd: featWorktree,
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'feat/wt' },
        targetBranch: 'main',
      });
      assert.equal(dirtyRes.status, 'targetWorktreeDirty');

      // 2. 清理目标工作树后成功合并并同步目标工作树文件
      rmSync(join(dir, 'dirty.txt'));
      const cleanRes = await gitMergeBranch({
        cwd: featWorktree,
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'feat/wt' },
        targetBranch: 'main',
      });
      assert.equal(cleanRes.status, 'merged');
      assert.equal(readFileSync(join(dir, 'new.txt'), 'utf8'), 'from wt\n');
      assert.equal((await getGitRepoStatus(featWorktree)).currentBranch, 'feat/wt');
      assert.equal((await getGitRepoStatus(dir)).isDirty, false);

      // 3. 跨工作树存在冲突时返回 conflicts 且目标工作树保持 NORMAL
      writeFileSync(join(dir, 'shared.txt'), 'main conflict\n');
      gitIn(dir, 'commit', '-am', 'main conflict');
      const mainBeforeConflict = gitIn(dir, 'rev-parse', 'HEAD');

      writeFileSync(join(featWorktree, 'shared.txt'), 'wt conflict\n');
      gitIn(featWorktree, 'commit', '-am', 'wt conflict');

      const conflictRes = await gitMergeBranch({
        cwd: featWorktree,
        direction: 'currentIntoTarget',
        source: { kind: 'local', name: 'feat/wt' },
        targetBranch: 'main',
      });
      assert.equal(conflictRes.status, 'conflicts');
      assert.ok(conflictRes.stderr.includes('shared.txt'));
      assert.equal(gitIn(dir, 'rev-parse', 'HEAD'), mainBeforeConflict);
      assert.equal((await getGitRepoStatus(dir)).repoState, 'NORMAL');
    } finally {
      rmSync(linkedParent, { recursive: true, force: true });
      cleanup();
    }
  });
});
