/**
 * @file 实现 M3 单分支隔离验收引擎（PreviewRunner）与远端分支 Git 状态巡检。
 * @implementation 复用 isolated-exec 的受控拉取、worktree 隔离执行与 node_modules 复用能力，在项目外独立临时 worktree 中检出目标分支、计算改动文件与 exclusivePaths 越界清单、检测 package-lock.json 漂移并执行验收命令。
 * @updated 2027-01-02T03:23:51+08:00
 */
import { randomUUID } from 'node:crypto';
import { mkdir, rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import type { VerificationCommandResult } from '#shared/branch-orchestration/index.js';
import { LocalGit } from '#server/modules/git/index.js';
import { detectOutOfScopeFiles } from '../git/conflict-radar.js';
import { isValidGitRefName } from '../git/ref.js';
import { catchMissingFile } from '#shared/utils/async.js';
import {
  assertIsolatedWorktreeRoot,
  fetchRemoteBranch,
  linkRepoNodeModulesIfReusable,
  runIsolatedShellCommands,
} from './isolated-exec.js';

export interface BranchPreviewVerificationInput {
  readonly repoPath: string;
  readonly worktreeRoot: string;
  readonly baseCommit: string;
  readonly parentBranch?: string;
  readonly branchName: string;
  readonly remoteBranchName?: string;
  readonly remoteName?: string;
  readonly fetchRemote?: boolean;
  readonly exclusivePaths: readonly string[];
  readonly sharedAppendPaths: readonly string[];
  readonly verificationCommands: readonly string[];
  readonly commandTimeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly onCheckoutOutput?: (message: string) => void;
  readonly onCheckoutFinish?: (info: {
    headCommit: string;
    changedFiles: string[];
    outOfScopeFiles: string[];
    lockfileChanged: boolean;
  }) => void;
  readonly onCommandStart?: (index: number, command: string) => void;
  readonly onCommandOutput?: (index: number, command: string, chunk: string) => void;
  readonly onCommandFinish?: (index: number, result: VerificationCommandResult) => void;
}

export interface BranchPreviewVerificationResult {
  readonly ok: boolean;
  readonly headCommit: string;
  readonly diffBase: string;
  readonly changedFiles: string[];
  readonly outOfScopeFiles: string[];
  readonly lockfileChanged: boolean;
  readonly commandResults: VerificationCommandResult[];
}

export interface RemoteBranchGitInspection {
  readonly remoteBranchExists: boolean;
  readonly latestCommit?: string;
  readonly aheadOfParent: number;
  readonly behindParent: number;
}

async function readBlobHash(git: LocalGit, rev: string, filePath: string): Promise<string | null> {
  try {
    const hash = await git.text([
      'rev-parse',
      '--verify',
      '--end-of-options',
      `${rev}:${filePath}`,
    ]);
    return hash.trim() || null;
  } catch {
    return null;
  }
}

async function resolveEffectiveDiffBase(
  git: LocalGit,
  options: {
    baseCommit: string;
    parentBranch?: string;
    remoteName: string;
    signal?: AbortSignal;
  },
): Promise<string> {
  const parentBranch = options.parentBranch?.trim();
  if (parentBranch && isValidGitRefName(parentBranch)) {
    const [remoteParent, localParent] = await Promise.all([
      git
        .oid(`refs/remotes/${options.remoteName}/${parentBranch}`, options.signal)
        .catch(() => undefined),
      git.oid(`refs/heads/${parentBranch}`, options.signal).catch(() => undefined),
    ]);
    if (remoteParent && localParent && remoteParent !== localParent) {
      const localIsAhead = await git
        .run(['merge-base', '--is-ancestor', remoteParent, localParent], { signal: options.signal })
        .then(() => true)
        .catch(() => false);
      return localIsAhead ? localParent : remoteParent;
    }
    if (remoteParent) return remoteParent;
    if (localParent) return localParent;
  }
  return options.baseCommit;
}

export async function runBranchPreviewVerification(
  input: BranchPreviewVerificationInput,
): Promise<BranchPreviewVerificationResult> {
  const remoteName = (input.remoteName ?? 'origin').trim();
  const targetBranch = (input.remoteBranchName ?? input.branchName).trim();
  if (!isValidGitRefName(targetBranch) || !isValidGitRefName(remoteName)) {
    throw new AppError('GIT_INVALID_BRANCH', `无效的分支或远端名称：${targetBranch}`, 400);
  }

  const safeWorktreeRoot = assertIsolatedWorktreeRoot(input.repoPath, input.worktreeRoot);
  const git = await LocalGit.open(input.repoPath);

  let headCommit: string | undefined;
  let fetchErrorMessage: string | null = null;
  if (input.fetchRemote !== false) {
    try {
      await fetchRemoteBranch({
        repoPath: input.repoPath,
        remoteName,
        branchName: targetBranch,
        signal: input.signal,
      });
      headCommit =
        (await git.oid(`refs/remotes/${remoteName}/${targetBranch}`)) ??
        (await git.oid('FETCH_HEAD'));
    } catch (error) {
      fetchErrorMessage = error instanceof Error ? error.message : String(error);
      // Only fall back to local refs/heads when caller did not explicitly target a remoteBranchName.
      if (!input.remoteBranchName) {
        headCommit = await git.oid(`refs/heads/${targetBranch}`);
      }
    }
  } else {
    headCommit = await git.oid(`refs/heads/${targetBranch}`);
  }

  if (!headCommit) {
    const detail = fetchErrorMessage ? `（fetch 失败：${fetchErrorMessage}）` : '';
    throw new AppError(
      'GIT_BRANCH_NOT_FOUND',
      `无法解析分支 ${targetBranch} 的提交（本地与远端 ${remoteName} 均未找到）${detail}。`,
      404,
    );
  }

  const effectiveBaseCommit = await resolveEffectiveDiffBase(git, {
    baseCommit: input.baseCommit,
    parentBranch: input.parentBranch,
    remoteName,
    signal: input.signal,
  });

  const diffBase = (
    await git.text(['merge-base', '--all', effectiveBaseCommit, headCommit], {
      signal: input.signal,
    })
  ).trim();
  if (diffBase.includes('\n'))
    throw new AppError('BRANCH_AMBIGUOUS_BASE', '存在多个共同祖先，请先同步父分支。', 409);
  const diffOut = await git.text([
    'diff',
    '--name-only',
    '--end-of-options',
    `${effectiveBaseCommit}...${headCommit}`,
  ]);
  const changedFiles = diffOut
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const outOfScopeFiles = detectOutOfScopeFiles(
    changedFiles,
    input.exclusivePaths,
    input.sharedAppendPaths,
  );

  const [baseLock, headLock] = await Promise.all([
    readBlobHash(git, effectiveBaseCommit, 'package-lock.json'),
    readBlobHash(git, headCommit, 'package-lock.json'),
  ]);
  const lockfileChanged = baseLock !== headLock;

  const orchestrationDir = join(safeWorktreeRoot, 'branch-orchestration');
  const runToken = randomUUID();
  const worktreePath = join(orchestrationDir, `preview-${runToken}`);
  const isolatedDataDir = join(orchestrationDir, `data-${runToken}`);
  await mkdir(orchestrationDir, { recursive: true, mode: 0o700 });
  await mkdir(isolatedDataDir, { recursive: true, mode: 0o700 });

  let worktreeAdded = false;
  let linkedNodeModulesPath: string | null = null;
  let commandResults: VerificationCommandResult[] = [];
  try {
    await git.run(['worktree', 'add', '--detach', worktreePath, headCommit]);
    worktreeAdded = true;
    input.onCheckoutFinish?.({
      headCommit,
      changedFiles,
      outOfScopeFiles,
      lockfileChanged,
    });

    if (input.verificationCommands.length > 0) {
      linkedNodeModulesPath = await linkRepoNodeModulesIfReusable(
        input.repoPath,
        worktreePath,
        lockfileChanged,
      ).catch(() => null);
      if (linkedNodeModulesPath) {
        input.onCheckoutOutput?.('Linked workspace node_modules into isolated preview worktree.');
      }
      commandResults = await runIsolatedShellCommands({
        cwd: worktreePath,
        dataDir: isolatedDataDir,
        commands: input.verificationCommands,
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

  const commandsPassed = commandResults.every((item) => item.exitCode === 0);
  return {
    ok: outOfScopeFiles.length === 0 && commandsPassed,
    headCommit,
    diffBase,
    changedFiles,
    outOfScopeFiles,
    lockfileChanged,
    commandResults,
  };
}

/**
 * 检查远端分支是否已创建，并计算相对 baseCommit 的提交数（aheadOfParent / behindParent）。
 * 远端分支不存在时不抛错，而是返回 remoteBranchExists: false。
 */
export async function inspectRemoteBranchGitState(options: {
  repoPath: string;
  remoteName?: string;
  branchName: string;
  baseCommit: string;
  parentBranch?: string;
  fetchRemote?: boolean;
  signal?: AbortSignal;
}): Promise<RemoteBranchGitInspection> {
  const remoteName = (options.remoteName ?? 'origin').trim();
  const branchName = options.branchName.trim();
  if (!isValidGitRefName(remoteName) || !isValidGitRefName(branchName)) {
    return { remoteBranchExists: false, aheadOfParent: 0, behindParent: 0 };
  }

  let fetchSucceeded = false;
  if (options.fetchRemote !== false) {
    try {
      await fetchRemoteBranch({
        repoPath: options.repoPath,
        remoteName,
        branchName,
        signal: options.signal,
      });
      fetchSucceeded = true;
    } catch {
      // Remote branch may not exist on origin yet.
      fetchSucceeded = false;
    }
  }

  try {
    const git = await LocalGit.open(options.repoPath, options.signal);
    const remoteRef = `refs/remotes/${remoteName}/${branchName}`;
    const remoteHead = await git.oid(remoteRef, options.signal);
    if (!remoteHead || (options.fetchRemote !== false && !fetchSucceeded)) {
      return { remoteBranchExists: false, aheadOfParent: 0, behindParent: 0 };
    }
    let behindParent = 0;
    let aheadOfParent = 0;
    try {
      const effectiveBase = await resolveEffectiveDiffBase(git, {
        baseCommit: options.baseCommit,
        parentBranch: options.parentBranch,
        remoteName,
        signal: options.signal,
      });
      const countsRaw = await git.text(
        ['rev-list', '--left-right', '--count', `${effectiveBase}...${remoteHead}`],
        { signal: options.signal },
      );
      const parts = countsRaw.trim().split(/\s+/);
      const parsedBehind = Number.parseInt(parts[0] ?? '0', 10);
      const parsedAhead = Number.parseInt(parts[1] ?? '0', 10);
      if (Number.isFinite(parsedBehind) && parsedBehind >= 0) behindParent = parsedBehind;
      if (Number.isFinite(parsedAhead) && parsedAhead >= 0) aheadOfParent = parsedAhead;
    } catch {
      // Fallback to 0/0 if baseCommit is unreachable.
    }
    return {
      remoteBranchExists: true,
      latestCommit: remoteHead,
      aheadOfParent,
      behindParent,
    };
  } catch {
    return { remoteBranchExists: false, aheadOfParent: 0, behindParent: 0 };
  }
}
