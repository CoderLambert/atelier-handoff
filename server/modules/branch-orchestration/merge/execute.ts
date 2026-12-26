/**
 * @file 实现波次 Checkpoint 安全合并至父分支及提交前卫生校验。
 * @implementation 合并前校验主工作区干净与父分支检出状态、Git 提交身份与签名配置，先执行 fail-closed Dry-Run，记录 checkpointCommit 后顺序 --no-ff 合并并在中途失败时自动回退至 Checkpoint。
 * @updated 2026-12-26T15:20:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { LocalGit } from '#server/modules/git/index.js';
import { isValidGitRefName } from '../git/ref.js';
import { dryRunMergeWave, type MergeTargetBranch } from './dry-run.js';

export const USER_COMMIT_OPTIONS = { userCommitConfig: true } as const;

export interface MergeWaveToParentInput {
  readonly repoPath: string;
  readonly worktreeRoot: string;
  readonly parentBranch: string;
  readonly remoteName?: string;
  readonly targets: readonly MergeTargetBranch[];
  readonly onCheckpointRecorded?: (checkpointCommit: string) => void;
  readonly signal?: AbortSignal;
}

export interface MergeWaveToParentResult {
  readonly ok: boolean;
  readonly parentBranch: string;
  readonly checkpointCommit: string;
  readonly headCommit: string;
  readonly mergedTaskIds: string[];
  readonly mergeCommits: Array<{
    readonly taskId: string;
    readonly branchName: string;
    readonly mergeCommit: string;
  }>;
}

export async function assertCleanParentCheckout(
  git: LocalGit,
  parentBranch: string,
): Promise<string> {
  const currentBranch = (await git.text(['branch', '--show-current'])).trim();
  if (currentBranch !== parentBranch) {
    throw new AppError(
      'GIT_PARENT_BRANCH_NOT_CHECKED_OUT',
      `当前主工作区检出的是 ${currentBranch || '(detached HEAD)'} 而非父分支 ${parentBranch}，请先切换到 ${parentBranch}。`,
      409,
    );
  }
  const status = (await git.text(['status', '--porcelain'])).trim();
  if (status.length > 0) {
    throw new AppError(
      'GIT_WORKTREE_DIRTY',
      '主工作区存在未提交改动，已阻止自动合并/回滚；请先提交或暂存当前改动。',
      409,
    );
  }
  const head = await git.oid('HEAD');
  if (!head) {
    throw new AppError('GIT_BASE_MISSING', `无法解析父分支 ${parentBranch} 的 HEAD 提交。`, 409);
  }
  return head;
}

export async function assertCommitConfigReady(git: LocalGit, signal?: AbortSignal): Promise<void> {
  const settings = { ...USER_COMMIT_OPTIONS, signal };
  const signing = await git.text(['config', '--type=bool', '--get', 'commit.gpgSign'], {
    ...settings,
    allowExit: [1],
  });
  if (signing.trim() === 'true') {
    throw new AppError(
      'GIT_COMMIT_SIGNING',
      '当前 Git 配置要求签名，请使用本机 Git 完成合并或回滚。',
      409,
    );
  }
  const identityFlags = ['-c', 'user.useConfigOnly=true'];
  try {
    await Promise.all(
      ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].map((key) =>
        git.text([...identityFlags, 'var', key], settings),
      ),
    );
  } catch (error) {
    if (error instanceof AppError && error.code === 'GIT_COMMAND_FAILED') {
      throw new AppError('GIT_COMMIT_IDENTITY', '请为本机 Git 配置提交者姓名和邮箱。', 409);
    }
    throw error;
  }
}

export async function mergeWaveToParent(
  input: MergeWaveToParentInput,
): Promise<MergeWaveToParentResult> {
  const remoteName = (input.remoteName ?? 'origin').trim();
  const parentBranch = input.parentBranch.trim();
  if (!isValidGitRefName(parentBranch) || !isValidGitRefName(remoteName)) {
    throw new AppError('GIT_INVALID_BRANCH', `无效的父分支或远端名称：${parentBranch}`, 400);
  }
  if (input.targets.length === 0) {
    throw new AppError('BRANCH_NO_MERGE_TARGETS', '没有可合并的目标分支。', 400);
  }

  const git = await LocalGit.open(input.repoPath);
  const checkpointCommit = await assertCleanParentCheckout(git, parentBranch);
  await assertCommitConfigReady(git, input.signal);

  // Fail-closed Dry-Run before touching the real parent branch.
  const dryRun = await dryRunMergeWave({
    repoPath: input.repoPath,
    worktreeRoot: input.worktreeRoot,
    parentBranch,
    remoteName,
    targets: input.targets,
    signal: input.signal,
  });
  if (!dryRun.ok) {
    const conflicted = dryRun.entries
      .filter((e) => !e.ok)
      .map((e) => `${e.branchName}(${e.conflictedFiles.join(', ') || 'conflict'})`)
      .join('; ');
    throw new AppError(
      'BRANCH_MERGE_CONFLICT',
      `Dry-Run 预合并检测到冲突，未修改父分支 ${parentBranch}：${conflicted}`,
      409,
    );
  }

  // Persist checkpoint BEFORE executing real merges.
  input.onCheckpointRecorded?.(checkpointCommit);

  const mergeCommits: Array<{ taskId: string; branchName: string; mergeCommit: string }> = [];
  for (const entry of dryRun.entries) {
    try {
      await git.run(
        [
          '-c',
          'user.useConfigOnly=true',
          'merge',
          '--no-ff',
          '--no-gpg-sign',
          '-m',
          `Merge branch '${entry.branchName}' into ${parentBranch}`,
          '--end-of-options',
          entry.headCommit,
        ],
        { ...USER_COMMIT_OPTIONS, signal: input.signal },
      );
      const mergeCommit = await git.oid('HEAD');
      if (!mergeCommit) {
        throw new AppError('GIT_COMMAND_FAILED', '合并后无法解析新的 HEAD 提交。', 500);
      }
      mergeCommits.push({
        taskId: entry.taskId,
        branchName: entry.branchName,
        mergeCommit,
      });
    } catch (error) {
      await git.run(['merge', '--abort']).catch(() => undefined);
      if (mergeCommits.length > 0) {
        try {
          await git.run(['reset', '--hard', '--end-of-options', checkpointCommit]);
        } catch (resetError) {
          throw new AppError(
            'GIT_PARTIAL_MERGE_RECOVERY_FAILED',
            `部分合并失败且自动回退至 Checkpoint ${checkpointCommit.slice(0, 8)} 失败：${resetError instanceof Error ? resetError.message : String(resetError)}`,
            500,
          );
        }
      }
      throw error;
    }
  }

  const headCommit = (await git.oid('HEAD')) ?? checkpointCommit;
  return {
    ok: true,
    parentBranch,
    checkpointCommit,
    headCommit,
    mergedTaskIds: mergeCommits.map((item) => item.taskId),
    mergeCommits,
  };
}
