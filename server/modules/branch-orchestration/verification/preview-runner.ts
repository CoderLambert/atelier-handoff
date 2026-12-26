/**
 * @file 实现 M3 单分支隔离验收引擎（PreviewRunner）。
 * @implementation 复用 hardened LocalGit 与托管 worktree 根目录 realpath 防重叠校验，通过受控 git fetch 拉取远端分支（不泄露凭据提示），在项目外的独立临时 worktree 中检出目标分支，计算改动文件与 exclusivePaths 越界清单、检测 package-lock.json 漂移，并在最小白名单环境变量与独立进程组隔离的 ATELIER_DATA_DIR 中运行 verificationCommands，结束时强制清理临时工作树与数据目录。
 * @updated 2026-12-26T12:20:00+08:00
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { access, lstat, mkdir, rm, symlink, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import type { VerificationCommandResult } from '#shared/branch-orchestration/index.js';
import { gitNullDevice } from '#server/infra/platform/path.js';
import { LocalGit } from '#server/modules/git/index.js';
import { directoriesOverlap } from '#server/modules/git/index.js';
import { detectOutOfScopeFiles } from '../git/conflict-radar.js';
import { isValidGitRefName } from '../git/ref.js';

const execFileAsync = promisify(execFile);

const MAX_COMMAND_OUTPUT_CHARS = 16_384;
const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;
const DEFAULT_FETCH_TIMEOUT_MS = 60_000;

const ALLOWED_COMMAND_ENV_KEYS = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TMPDIR',
  'TEMP',
  'TMP',
  'TERM',
  'COLORTERM',
  'NODE_ENV',
  'FORCE_COLOR',
  'NO_COLOR',
  'NVM_DIR',
  'VOLTA_HOME',
  'PNPM_HOME',
  'CARGO_HOME',
  'GOPATH',
  'SSH_AUTH_SOCK',
  'SystemRoot',
  'ComSpec',
  'PATHEXT',
] as const;

export function buildIsolatedCommandEnv(dataDir?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    CI: '1',
  };
  for (const key of ALLOWED_COMMAND_ENV_KEYS) {
    const value = process.env[key];
    if (value !== undefined) {
      env[key] = value;
    }
  }
  if (dataDir) {
    env.ATELIER_DATA_DIR = dataDir;
  }
  return env;
}

function canonicalizePath(targetPath: string): string {
  const resolved = resolve(targetPath);
  const missingSegments: string[] = [];
  let cursor = resolved;
  while (true) {
    try {
      const realAncestor = realpathSync(cursor);
      return missingSegments.length > 0
        ? join(realAncestor, ...missingSegments.reverse())
        : realAncestor;
    } catch {
      const parent = dirname(cursor);
      if (parent === cursor) {
        return resolved;
      }
      missingSegments.push(basename(cursor));
      cursor = parent;
    }
  }
}

export function assertIsolatedWorktreeRoot(repoPath: string, worktreeRoot: string): string {
  const resolvedRepo = canonicalizePath(repoPath);
  const resolvedRoot = canonicalizePath(worktreeRoot);
  if (directoriesOverlap(resolvedRepo, resolvedRoot)) {
    throw new AppError(
      'GIT_DIRECTORY_OVERLAP',
      '托管 worktree 根目录不得与项目仓库目录重叠。',
      409,
    );
  }
  return resolvedRoot;
}

/**
 * 以受控方式执行单分支 git fetch，绕过 LocalGit 仅用于离线操作的 protocol.allow=never，
 * 同时保留 core.hooksPath=/dev/null、core.fsmonitor=false 与禁止交互式凭据提示的加固约束。
 */
export async function fetchRemoteBranch(options: {
  repoPath: string;
  remoteName: string;
  branchName: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<void> {
  const remoteName = options.remoteName.trim();
  const branchName = options.branchName.trim();
  if (!isValidGitRefName(remoteName) || !isValidGitRefName(branchName)) {
    throw new AppError('GIT_INVALID_BRANCH', `无效的分支或远端名称：${branchName}`, 400);
  }
  const refspec = `+refs/heads/${branchName}:refs/remotes/${remoteName}/${branchName}`;
  await execFileAsync(
    'git',
    [
      '-c',
      `core.hooksPath=${gitNullDevice}`,
      '-c',
      'core.fsmonitor=false',
      '-c',
      'submodule.recurse=false',
      '-c',
      'credential.helper=',
      'fetch',
      '--no-tags',
      '--end-of-options',
      remoteName,
      refspec,
    ],
    {
      cwd: options.repoPath,
      timeout: options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
      signal: options.signal,
      env: {
        ...buildIsolatedCommandEnv(),
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: '',
      },
    },
  );
}

function terminateChildProcessTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid && process.platform !== 'win32') {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // Fallback to direct child signal if process group already exited.
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Ignore if already exited.
  }
}

export async function runIsolatedShellCommands(options: {
  cwd: string;
  dataDir: string;
  commands: readonly string[];
  timeoutMs?: number;
  signal?: AbortSignal;
  onCommandStart?: (index: number, command: string) => void;
  onCommandOutput?: (index: number, command: string, chunk: string) => void;
  onCommandFinish?: (index: number, result: VerificationCommandResult) => void;
}): Promise<VerificationCommandResult[]> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
  const results: VerificationCommandResult[] = [];
  const isolatedEnv = buildIsolatedCommandEnv(options.dataDir);

  for (let index = 0; index < options.commands.length; index += 1) {
    const command = options.commands[index];
    if (!command) continue;
    options.signal?.throwIfAborted();
    options.onCommandStart?.(index, command);
    const startedAt = Date.now();
    const res = await new Promise<VerificationCommandResult>((resolveResult) => {
      let output = '';
      let timedOut = false;
      let settled = false;
      let forceKillTimer: ReturnType<typeof setTimeout> | null = null;

      const append = (chunk: Buffer | string) => {
        const text = chunk.toString();
        output += text;
        if (output.length > MAX_COMMAND_OUTPUT_CHARS) {
          output = output.slice(output.length - MAX_COMMAND_OUTPUT_CHARS);
        }
        if (text) {
          options.onCommandOutput?.(index, command, text);
        }
      };

      const child = spawn(command, {
        cwd: options.cwd,
        shell: true,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: isolatedEnv,
      });

      const finish = (exitCode: number) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (forceKillTimer) clearTimeout(forceKillTimer);
        options.signal?.removeEventListener('abort', onAbort);
        resolveResult({
          command,
          exitCode,
          timedOut,
          durationMs: Date.now() - startedAt,
          output: output.trim(),
        });
      };

      const killTreeWithEscalation = () => {
        terminateChildProcessTree(child, 'SIGTERM');
        forceKillTimer = setTimeout(() => terminateChildProcessTree(child, 'SIGKILL'), 2_000);
        forceKillTimer.unref();
      };

      const onAbort = () => {
        killTreeWithEscalation();
        finish(130);
      };

      const timer = setTimeout(() => {
        timedOut = true;
        killTreeWithEscalation();
      }, timeoutMs);

      options.signal?.addEventListener('abort', onAbort, { once: true });
      child.stdout?.on('data', append);
      child.stderr?.on('data', append);
      child.on('error', (error) => {
        append(`\n${error.message}`);
        finish(1);
      });
      child.on('close', (code) => {
        finish(timedOut ? 124 : (code ?? 1));
      });
    });

    results.push(res);
    options.onCommandFinish?.(index, res);
    if (res.exitCode !== 0) break;
  }

  return results;
}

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
  readonly changedFiles: string[];
  readonly outOfScopeFiles: string[];
  readonly lockfileChanged: boolean;
  readonly commandResults: VerificationCommandResult[];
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

export async function linkRepoNodeModulesIfReusable(
  repoPath: string,
  worktreePath: string,
  lockfileChanged: boolean,
): Promise<string | null> {
  if (lockfileChanged) return null;
  const sourceNodeModules = join(repoPath, 'node_modules');
  const targetNodeModules = join(worktreePath, 'node_modules');
  try {
    await access(sourceNodeModules);
  } catch {
    return null;
  }
  try {
    await lstat(targetNodeModules);
    return null;
  } catch {
    // Fresh worktree does not have node_modules yet.
  }
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  await symlink(sourceNodeModules, targetNodeModules, linkType);
  return targetNodeModules;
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
      await unlink(linkedNodeModulesPath).catch(() => undefined);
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
    changedFiles,
    outOfScopeFiles,
    lockfileChanged,
    commandResults,
  };
}

export interface RemoteBranchGitInspection {
  readonly remoteBranchExists: boolean;
  readonly latestCommit?: string;
  readonly aheadOfParent: number;
  readonly behindParent: number;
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
