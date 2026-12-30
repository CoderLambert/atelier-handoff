/**
 * @file 实现多分支 Dry-Run 预合并冲突矩阵与集成验收命令执行。
 * @implementation 在托管目录的临时分离 worktree 中顺序 --no-ff 预合并目标分支并收集冲突文件清单，全绿时按需复用 node_modules 运行集成验收命令，结束时强制清理临时工作树与数据目录。
 * @updated 2026-12-26T15:20:00+08:00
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
import { catchMissingFile } from '#shared/utils/async.js';
import {
  assertIsolatedWorktreeRoot,
  fetchRemoteBranch,
  linkRepoNodeModulesIfReusable,
  runIsolatedShellCommands,
} from '../verification/isolated-exec.js';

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
      await unlink(linkedNodeModulesPath).catch(catchMissingFile(undefined));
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
