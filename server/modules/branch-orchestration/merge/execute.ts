/**
 * @file 实现 M3 多分支 Dry-Run 预合并、Checkpoint 安全合并与 git revert -m 1 回滚协调器（MergeCoordinator）。
 * @implementation 所有预合并均在托管目录的临时分离 worktree 中完成，零污染主仓库；真实合并与 revert 回滚开启 userCommitConfig 并前置校验提交身份/签名偏好，合并前强制校验干净工作区、父分支检出状态与 Dry-Run 绿灯，落盘 checkpointCommit 后再顺序 --no-ff 合并；回滚默认采用非破坏性 git revert -m 1，对已推送提交强制阻止 reset --hard。
 * @updated 2026-12-26T12:20:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { mkdir, rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import type {
  MergeMatrixEntry,
  VerificationCommandResult,
} from '#shared/branch-orchestration/index.js';
import { LocalGit } from '#server/modules/git/index.js';
import { isValidGitRefName } from '../git/ref.js';
import {
  assertIsolatedWorktreeRoot,
  fetchRemoteBranch,
  linkRepoNodeModulesIfReusable,
  runIsolatedShellCommands,
} from '../verification/preview-runner.js';

export interface MergeTargetBranch {
  readonly taskId: string;
  readonly branchName: string;
  readonly remoteBranchName?: string;
}

export interface DryRunMergeWaveInput {
  readonly repoPath: string;
  readonly worktreeRoot: string;
  readonly parentBranch: string;
  readonly remoteName?: string;
  readonly targets: readonly MergeTargetBranch[];
  readonly runIntegrationCommands?: readonly string[];
  readonly commandTimeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly onMergeEntry?: (entry: MergeMatrixEntry) => void;
  readonly onMergeMatrixFinish?: (entries: readonly MergeMatrixEntry[]) => void;
  readonly onCommandStart?: (index: number, command: string) => void;
  readonly onCommandOutput?: (index: number, command: string, chunk: string) => void;
  readonly onCommandFinish?: (index: number, result: VerificationCommandResult) => void;
}

export interface DryRunMergeWaveResult {
  readonly ok: boolean;
  readonly parentBranch: string;
  readonly parentHead: string;
  readonly entries: MergeMatrixEntry[];
  readonly integrationResults: VerificationCommandResult[];
}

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

async function resolveBranchCommit(
  git: LocalGit,
  repoPath: string,
  branchName: string,
  remoteName: string,
  preferRemote: boolean,
  signal?: AbortSignal,
): Promise<string> {
  if (!isValidGitRefName(branchName)) {
    throw new AppError('GIT_INVALID_BRANCH', `无效的分支名称：${branchName}`, 400);
  }
  if (!preferRemote) {
    const localOid = await git.oid(`refs/heads/${branchName}`);
    if (localOid) return localOid;
  }
  const remoteOid = await git.oid(`refs/remotes/${remoteName}/${branchName}`);
  if (remoteOid) return remoteOid;
  await fetchRemoteBranch({ repoPath, remoteName, branchName, signal }).catch(() => undefined);
  const fetchedRemoteOid = await git.oid(`refs/remotes/${remoteName}/${branchName}`);
  if (fetchedRemoteOid) return fetchedRemoteOid;
  if (preferRemote) {
    const fallbackLocalOid = await git.oid(`refs/heads/${branchName}`);
    if (fallbackLocalOid) return fallbackLocalOid;
  }
  throw new AppError(
    'GIT_BRANCH_NOT_FOUND',
    `找不到待合并分支 ${branchName}（本地与 ${remoteName}/${branchName} 均不存在）。`,
    404,
  );
}

async function assertCleanParentCheckout(git: LocalGit, parentBranch: string): Promise<string> {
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

const USER_COMMIT_OPTIONS = { userCommitConfig: true } as const;

async function assertCommitConfigReady(git: LocalGit, signal?: AbortSignal): Promise<void> {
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

export async function dryRunMergeWave(input: DryRunMergeWaveInput): Promise<DryRunMergeWaveResult> {
  const remoteName = (input.remoteName ?? 'origin').trim();
  const parentBranch = input.parentBranch.trim();
  if (!isValidGitRefName(parentBranch) || !isValidGitRefName(remoteName)) {
    throw new AppError('GIT_INVALID_BRANCH', `无效的父分支或远端名称：${parentBranch}`, 400);
  }
  if (input.targets.length === 0) {
    throw new AppError('BRANCH_NO_MERGE_TARGETS', '没有可预合并的目标分支。', 400);
  }

  const safeWorktreeRoot = assertIsolatedWorktreeRoot(input.repoPath, input.worktreeRoot);
  const git = await LocalGit.open(input.repoPath);
  const parentHead = await git.oid(`refs/heads/${parentBranch}`);
  if (!parentHead) {
    throw new AppError('GIT_BASE_MISSING', `找不到本地父分支：${parentBranch}`, 409);
  }

  const resolvedTargets: Array<{ taskId: string; branchName: string; headCommit: string }> = [];
  for (const target of input.targets) {
    const refBranch = (target.remoteBranchName ?? target.branchName).trim();
    const headCommit = await resolveBranchCommit(
      git,
      input.repoPath,
      refBranch,
      remoteName,
      Boolean(target.remoteBranchName),
      input.signal,
    );
    resolvedTargets.push({ taskId: target.taskId, branchName: target.branchName, headCommit });
  }

  const orchestrationDir = join(safeWorktreeRoot, 'branch-orchestration');
  const runToken = randomUUID();
  const worktreePath = join(orchestrationDir, `dryrun-${runToken}`);
  const isolatedDataDir = join(orchestrationDir, `data-${runToken}`);
  await mkdir(orchestrationDir, { recursive: true, mode: 0o700 });
  await mkdir(isolatedDataDir, { recursive: true, mode: 0o700 });

  let worktreeAdded = false;
  let linkedNodeModulesPath: string | null = null;
  const entries: MergeMatrixEntry[] = [];
  let integrationResults: VerificationCommandResult[] = [];

  try {
    await git.run(['worktree', 'add', '--detach', worktreePath, parentHead]);
    worktreeAdded = true;
    const wtGit = await LocalGit.open(worktreePath);

    for (const target of resolvedTargets) {
      input.signal?.throwIfAborted();
      try {
        await wtGit.run([
          '-c',
          'user.name=Atelier Merge Dry-Run',
          '-c',
          'user.email=atelier-dryrun@local',
          '-c',
          'commit.gpgSign=false',
          'merge',
          '--no-ff',
          '--no-edit',
          '--end-of-options',
          target.headCommit,
        ]);
        const entry: MergeMatrixEntry = {
          taskId: target.taskId,
          branchName: target.branchName,
          headCommit: target.headCommit,
          ok: true,
          conflictedFiles: [],
        };
        entries.push(entry);
        input.onMergeEntry?.(entry);
      } catch (error) {
        const conflictedOut = await wtGit
          .text(['diff', '--name-only', '--diff-filter=U'])
          .catch(() => '');
        const conflictedFiles = conflictedOut
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        await wtGit.run(['merge', '--abort']).catch(() => undefined);
        const entry: MergeMatrixEntry = {
          taskId: target.taskId,
          branchName: target.branchName,
          headCommit: target.headCommit,
          ok: false,
          conflictedFiles,
          message: error instanceof Error ? error.message : 'merge conflict',
        };
        entries.push(entry);
        input.onMergeEntry?.(entry);
      }
    }
    input.onMergeMatrixFinish?.(entries);

    const allMergedCleanly = entries.every((entry) => entry.ok);
    if (
      allMergedCleanly &&
      input.runIntegrationCommands &&
      input.runIntegrationCommands.length > 0
    ) {
      linkedNodeModulesPath = await linkRepoNodeModulesIfReusable(
        input.repoPath,
        worktreePath,
        false,
      ).catch(() => null);
      integrationResults = await runIsolatedShellCommands({
        cwd: worktreePath,
        dataDir: isolatedDataDir,
        commands: input.runIntegrationCommands,
        timeoutMs: input.commandTimeoutMs,
        signal: input.signal,
        onCommandStart: input.onCommandStart,
        onCommandOutput: input.onCommandOutput,
        onCommandFinish: input.onCommandFinish,
      });
    }
  } finally {
    if (linkedNodeModulesPath) {
      await unlink(linkedNodeModulesPath).catch(() => undefined);
    }
    if (worktreeAdded) {
      await git.run(['worktree', 'remove', '--force', worktreePath]).catch(() => undefined);
    }
    await rm(worktreePath, { recursive: true, force: true }).catch(() => undefined);
    await rm(isolatedDataDir, { recursive: true, force: true }).catch(() => undefined);
  }

  const ok =
    entries.every((entry) => entry.ok) && integrationResults.every((res) => res.exitCode === 0);

  return {
    ok,
    parentBranch,
    parentHead,
    entries,
    integrationResults,
  };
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
