/**
 * @file 实现波次合并后的安全回滚（默认非破坏性 git revert -m 1，受控 reset --hard）。
 * @implementation 回滚前校验主工作区干净与 Checkpoint 存在；对 reset 策略要求显式 confirmReset=true 并在远端已包含 Checkpoint 之后提交时 fail-closed 拦截，默认按逆序逐个 git revert -m 1 并在冲突时自动中止。
 * @updated 2026-12-26T15:20:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { LocalGit } from '#server/modules/git/index.js';
import { isValidGitRefName } from '../git/ref.js';
import {
  USER_COMMIT_OPTIONS,
  assertCleanParentCheckout,
  assertCommitConfigReady,
} from './execute.js';

export interface RollbackWaveMergeInput {
  readonly repoPath: string;
  readonly parentBranch: string;
  readonly remoteName?: string;
  readonly checkpointCommit: string;
  readonly strategy?: 'auto' | 'revert' | 'reset';
  readonly confirmReset?: boolean;
}

export interface RollbackWaveMergeResult {
  readonly strategy: 'revert' | 'reset';
  readonly previousHead: string;
  readonly currentHead: string;
  readonly revertedCommits: string[];
}

export async function rollbackWaveMerge(
  input: RollbackWaveMergeInput,
): Promise<RollbackWaveMergeResult> {
  const remoteName = (input.remoteName ?? 'origin').trim();
  const parentBranch = input.parentBranch.trim();
  if (!isValidGitRefName(parentBranch) || !isValidGitRefName(remoteName)) {
    throw new AppError('GIT_INVALID_BRANCH', `无效的父分支或远端名称：${parentBranch}`, 400);
  }

  const git = await LocalGit.open(input.repoPath);
  const previousHead = await assertCleanParentCheckout(git, parentBranch);

  const checkpointOid = await git.oid(input.checkpointCommit);
  if (!checkpointOid) {
    throw new AppError(
      'BRANCH_NO_CHECKPOINT',
      `找不到有效的 Checkpoint 提交：${input.checkpointCommit}`,
      409,
    );
  }

  if (previousHead === checkpointOid) {
    return {
      strategy: input.strategy === 'reset' ? 'reset' : 'revert',
      previousHead,
      currentHead: previousHead,
      revertedCommits: [],
    };
  }

  const requestedStrategy = input.strategy ?? 'auto';
  const useReset = requestedStrategy === 'reset';

  if (useReset) {
    if (!input.confirmReset) {
      throw new AppError(
        'GIT_RESET_CONFIRM_REQUIRED',
        '执行 git reset --hard 回滚必须显式确认 confirmReset=true。',
        400,
      );
    }
    // Fail closed if remote already contains commits beyond checkpointCommit.
    const remoteOid = await git.oid(`refs/remotes/${remoteName}/${parentBranch}`);
    if (remoteOid && remoteOid !== checkpointOid) {
      let checkpointIsAncestorOfRemote = false;
      try {
        await git.run([
          'merge-base',
          '--is-ancestor',
          '--end-of-options',
          checkpointOid,
          remoteOid,
        ]);
        checkpointIsAncestorOfRemote = true;
      } catch {
        checkpointIsAncestorOfRemote = false;
      }
      if (checkpointIsAncestorOfRemote) {
        throw new AppError(
          'GIT_RESET_BLOCKED_PUSHED',
          `远端 ${remoteName}/${parentBranch} 已包含 Checkpoint 之后的提交，禁止使用 reset --hard；请改用非破坏性 git revert -m 1 回滚。`,
          409,
        );
      }
    }

    await git.run(['reset', '--hard', '--end-of-options', checkpointOid]);
    const currentHead = (await git.oid('HEAD')) ?? checkpointOid;
    return {
      strategy: 'reset',
      previousHead,
      currentHead,
      revertedCommits: [],
    };
  }

  // Non-destructive git revert -m 1 in reverse chronological order (newest merge first).
  const mergeListOut = await git.text([
    'rev-list',
    '--first-parent',
    '--merges',
    '--end-of-options',
    `${checkpointOid}..HEAD`,
  ]);
  const mergeShas = mergeListOut
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  if (mergeShas.length === 0) {
    throw new AppError(
      'BRANCH_NO_MERGE_COMMITS',
      `在 ${checkpointOid.slice(0, 8)}..HEAD 之间未找到可 revert 的合并提交。`,
      409,
    );
  }

  await assertCommitConfigReady(git);

  const revertedCommits: string[] = [];
  for (const sha of mergeShas) {
    try {
      await git.run(
        [
          '-c',
          'user.useConfigOnly=true',
          'revert',
          '--no-edit',
          '--no-gpg-sign',
          '-m',
          '1',
          '--end-of-options',
          sha,
        ],
        USER_COMMIT_OPTIONS,
      );
      revertedCommits.push(sha);
    } catch {
      await git.run(['revert', '--abort']).catch(() => undefined);
      throw new AppError(
        'GIT_REVERT_CONFLICT',
        `回滚合并提交 ${sha.slice(0, 8)} 时发生冲突，已自动中止 revert，请手动处理。`,
        409,
      );
    }
  }

  const currentHead = (await git.oid('HEAD')) ?? previousHead;
  return {
    strategy: 'revert',
    previousHead,
    currentHead,
    revertedCommits,
  };
}
