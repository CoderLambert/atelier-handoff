/**
 * @file 实现本地父分支向远端分支的安全无损快进（fast-forward）同步。
 * @implementation 复用 fetchRemoteBranch、LocalGit 与 runCloudGitPreflight：先受控拉取远端跟踪分支，未检出分支校验祖先关系后通过原子 update-ref CAS 快进，已检出分支校验工作区干净与 HEAD 未漂移后执行 git merge --ff-only；对分叉、本地领先、worktree 检测失败或脏工作区一律 fail-closed 拦截。
 * @updated 2027-01-02T12:25:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  GitPreflightResult,
  LocalParentSyncStrategy,
} from '#shared/branch-orchestration/index.js';
import { LocalGit } from '#server/modules/git/index.js';
import { fetchRemoteBranch } from '../verification/isolated-exec.js';
import { runCloudGitPreflight, type GitCommandRunner } from './preflight.js';
import { isValidGitRefName } from './ref.js';

export interface SyncLocalParentFastForwardResult {
  readonly parentBranch: string;
  readonly previousHead: string;
  readonly newHead: string;
  readonly strategy: LocalParentSyncStrategy;
  readonly preflight: GitPreflightResult;
}

function createRunnerForPath(cwd: string, signal?: AbortSignal): Promise<GitCommandRunner> {
  return LocalGit.open(cwd).then((git) => async (args: string[]) => {
    try {
      const stdout = await git.text(args, signal ? { signal } : undefined);
      return { exitCode: 0, stdout, stderr: '' };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'git command failed';
      return { exitCode: 1, stdout: '', stderr: message };
    }
  });
}

function findCheckedOutWorktreePath(porcelainOutput: string, branchName: string): string | null {
  const targetRef = `refs/heads/${branchName}`;
  const blocks = porcelainOutput.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    let worktreePath: string | null = null;
    let branchRef: string | null = null;
    for (const rawLine of block.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.startsWith('worktree ')) {
        worktreePath = line.slice('worktree '.length).trim();
      } else if (line.startsWith('branch ')) {
        branchRef = line.slice('branch '.length).trim();
      }
    }
    if (worktreePath && branchRef === targetRef) {
      return worktreePath;
    }
  }
  return null;
}

export async function syncLocalParentFastForward(options: {
  repoPath: string;
  parentBranch: string;
  remoteName?: string;
  runGit?: GitCommandRunner;
  signal?: AbortSignal;
}): Promise<SyncLocalParentFastForwardResult> {
  const remoteName = (options.remoteName ?? 'origin').trim();
  const parentBranch = options.parentBranch.trim();

  if (!isValidGitRefName(parentBranch) || !isValidGitRefName(remoteName)) {
    throw new AppError(
      'INVALID_GIT_REF',
      '父分支或远端名称无效，无法执行本地父分支快进同步。',
      400,
    );
  }

  // 1. Refresh remote tracking ref via controlled single-branch fetch.
  if (!options.runGit) {
    try {
      await fetchRemoteBranch({
        repoPath: options.repoPath,
        remoteName,
        branchName: parentBranch,
        signal: options.signal,
      });
    } catch (error) {
      throw new AppError(
        'GIT_FETCH_FAILED',
        `拉取远端 ${remoteName}/${parentBranch} 失败：${error instanceof Error ? error.message : '未知错误'}`,
        502,
      );
    }
  }

  const runGit = options.runGit ?? (await createRunnerForPath(options.repoPath, options.signal));

  // 2. Inspect local vs remote divergence before mutating any ref.
  const before = await runCloudGitPreflight({
    repoPath: options.repoPath,
    parentBranch,
    remoteName,
    runGit,
  });

  const previousHead = before.localHead ?? '';
  const remoteHead = before.remoteHead ?? '';

  if (!previousHead || !remoteHead) {
    throw new AppError(
      'LOCAL_PARENT_SYNC_BLOCKED',
      before.issues[0]?.message ?? `无法定位 ${parentBranch} 或 ${remoteName}/${parentBranch}。`,
      409,
    );
  }

  if (before.aheadCount > 0) {
    throw new AppError(
      'LOCAL_PARENT_DIVERGED',
      `本地 ${parentBranch} 包含 ${before.aheadCount} 个未推送提交，无法自动快进同步，请先推送或手动变基。`,
      409,
    );
  }

  if (before.behindCount === 0 && before.ok) {
    return {
      parentBranch,
      previousHead,
      newHead: previousHead,
      strategy: 'already_synced',
      preflight: before,
    };
  }

  if (!before.ok && before.behindCount === 0) {
    throw new AppError(
      'LOCAL_PARENT_SYNC_BLOCKED',
      before.issues[0]?.message ?? `预检未通过，无法执行 ${parentBranch} 自动快进同步。`,
      409,
    );
  }

  // 3. Detect whether parentBranch is checked out in any worktree (fail-closed on error).
  const worktreeList = await runGit(['worktree', 'list', '--porcelain'], options.repoPath);
  if (worktreeList.exitCode !== 0) {
    throw new AppError(
      'LOCAL_PARENT_SYNC_FAILED',
      `检测本地 worktree 状态失败：${worktreeList.stderr.trim() || '未知错误'}`,
      500,
    );
  }
  const checkedOutPath = findCheckedOutWorktreePath(worktreeList.stdout, parentBranch);

  let strategy: LocalParentSyncStrategy;
  if (checkedOutPath) {
    const wtRunner = options.runGit ?? (await createRunnerForPath(checkedOutPath, options.signal));
    const statusRes = await wtRunner(['status', '--porcelain'], checkedOutPath);
    if (statusRes.exitCode !== 0) {
      throw new AppError(
        'LOCAL_PARENT_SYNC_FAILED',
        `检查父分支工作区状态失败：${statusRes.stderr.trim() || '未知错误'}`,
        500,
      );
    }
    if (statusRes.stdout.trim().length > 0) {
      throw new AppError(
        'LOCAL_PARENT_WORKTREE_DIRTY',
        `本地父分支 ${parentBranch} 所在工作区存在未提交改动，无法自动快进同步，请先提交或暂存。`,
        409,
      );
    }
    const headRes = await wtRunner(['rev-parse', 'HEAD'], checkedOutPath);
    if (headRes.exitCode !== 0 || headRes.stdout.trim() !== previousHead) {
      throw new AppError(
        'LOCAL_PARENT_FF_FAILED',
        `父分支工作区 HEAD 在同步期间发生变化，已中止快进合并，请重试。`,
        409,
      );
    }
    const mergeRes = await wtRunner(
      ['merge', '--ff-only', `refs/remotes/${remoteName}/${parentBranch}`],
      checkedOutPath,
    );
    if (mergeRes.exitCode !== 0) {
      throw new AppError(
        'LOCAL_PARENT_FF_FAILED',
        `快进合并 ${parentBranch} 失败：${mergeRes.stderr.trim() || '分支已分叉或存在冲突'}`,
        409,
      );
    }
    strategy = 'worktree_ff_merge';
  } else {
    // Verify strict fast-forward ancestry and atomically advance refs/heads/<parentBranch> via CAS.
    const ancestorRes = await runGit(
      ['merge-base', '--is-ancestor', previousHead, remoteHead],
      options.repoPath,
    );
    if (ancestorRes.exitCode !== 0) {
      throw new AppError(
        'LOCAL_PARENT_DIVERGED',
        `本地 ${parentBranch} 与远端 ${remoteName}/${parentBranch} 已分叉，无法安全快进同步。`,
        409,
      );
    }
    const updateRes = await runGit(
      ['update-ref', `refs/heads/${parentBranch}`, remoteHead, previousHead],
      options.repoPath,
    );
    if (updateRes.exitCode !== 0) {
      throw new AppError(
        'LOCAL_PARENT_FF_FAILED',
        `快进更新本地分支 ${parentBranch} 失败：${updateRes.stderr.trim() || '引用已发生变化'}`,
        409,
      );
    }
    strategy = 'fetch_refspec';
  }

  // 4. Re-verify preflight post-sync.
  const after = await runCloudGitPreflight({
    repoPath: options.repoPath,
    parentBranch,
    remoteName,
    runGit,
  });
  if (!after.ok || !after.localHead) {
    throw new AppError(
      'LOCAL_PARENT_SYNC_INCOMPLETE',
      after.issues[0]?.message ?? '同步后预检仍未通过，请刷新后核对。',
      409,
    );
  }

  return {
    parentBranch,
    previousHead,
    newHead: after.localHead,
    strategy,
    preflight: after,
  };
}
