/**
 * @file 实现 M3 单分支隔离验收引擎（PreviewRunner）。
 * @implementation 复用 hardened LocalGit 与托管 worktree 根目录防重叠校验，在项目外的独立临时 worktree 中检出目标分支，计算改动文件与 exclusivePaths 越界清单、检测 package-lock.json 漂移，并在隔离的 ATELIER_DATA_DIR 环境中运行 verificationCommands，结束时强制清理临时工作树与数据目录。
 * @updated 2026-12-23T02:05:00+08:00
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { AppError } from '#shared/errors.js';
import type { VerificationCommandResult } from '#shared/branch-orchestration/index.js';
import { LocalGit } from '#server/modules/git/git-cli.js';
import { directoriesOverlap } from '#server/modules/git/worktree/lease-manager.js';
import { detectOutOfScopeFiles } from './conflict-radar.js';
import { isValidGitRefName } from './git-ref.js';

const MAX_COMMAND_OUTPUT_CHARS = 16_384;
const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;

export function assertIsolatedWorktreeRoot(repoPath: string, worktreeRoot: string): string {
  const resolvedRepo = resolve(repoPath);
  const resolvedRoot = resolve(worktreeRoot);
  if (directoriesOverlap(resolvedRepo, resolvedRoot)) {
    throw new AppError(
      'GIT_DIRECTORY_OVERLAP',
      '托管 worktree 根目录不得与项目仓库目录重叠。',
      409,
    );
  }
  return resolvedRoot;
}

export async function runIsolatedShellCommands(options: {
  cwd: string;
  dataDir: string;
  commands: readonly string[];
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<VerificationCommandResult[]> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
  const results: VerificationCommandResult[] = [];

  for (const command of options.commands) {
    options.signal?.throwIfAborted();
    const startedAt = Date.now();
    const res = await new Promise<VerificationCommandResult>((resolveResult) => {
      let output = '';
      let timedOut = false;
      let settled = false;

      const append = (chunk: Buffer | string) => {
        output += chunk.toString();
        if (output.length > MAX_COMMAND_OUTPUT_CHARS) {
          output = output.slice(output.length - MAX_COMMAND_OUTPUT_CHARS);
        }
      };

      const child = spawn(command, {
        cwd: options.cwd,
        shell: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          ATELIER_DATA_DIR: options.dataDir,
          CI: '1',
        },
      });

      const finish = (exitCode: number) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
        resolveResult({
          command,
          exitCode,
          timedOut,
          durationMs: Date.now() - startedAt,
          output: output.trim(),
        });
      };

      const onAbort = () => {
        child.kill('SIGTERM');
        finish(130);
      };

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 2_000).unref();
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
    if (res.exitCode !== 0) break;
  }

  return results;
}

export interface BranchPreviewVerificationInput {
  readonly repoPath: string;
  readonly worktreeRoot: string;
  readonly baseCommit: string;
  readonly branchName: string;
  readonly remoteBranchName?: string;
  readonly remoteName?: string;
  readonly fetchRemote?: boolean;
  readonly exclusivePaths: readonly string[];
  readonly sharedAppendPaths: readonly string[];
  readonly verificationCommands: readonly string[];
  readonly commandTimeoutMs?: number;
  readonly signal?: AbortSignal;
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
  if (input.fetchRemote !== false) {
    try {
      await git.run(['fetch', '--end-of-options', remoteName, `refs/heads/${targetBranch}`]);
      headCommit = await git.oid('FETCH_HEAD');
    } catch {
      // Fallback to local branch if remote fetch is unavailable (e.g. local-worktree task).
      headCommit = await git.oid(`refs/heads/${targetBranch}`);
    }
  } else {
    headCommit = await git.oid(`refs/heads/${targetBranch}`);
  }

  if (!headCommit) {
    throw new AppError(
      'GIT_BRANCH_NOT_FOUND',
      `无法解析分支 ${targetBranch} 的提交（本地与远端 ${remoteName} 均未找到）。`,
      404,
    );
  }

  const diffOut = await git.text([
    'diff',
    '--name-only',
    '--end-of-options',
    `${input.baseCommit}...${headCommit}`,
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
    readBlobHash(git, input.baseCommit, 'package-lock.json'),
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
  let commandResults: VerificationCommandResult[] = [];
  try {
    await git.run(['worktree', 'add', '--detach', worktreePath, headCommit]);
    worktreeAdded = true;

    if (input.verificationCommands.length > 0) {
      commandResults = await runIsolatedShellCommands({
        cwd: worktreePath,
        dataDir: isolatedDataDir,
        commands: input.verificationCommands,
        timeoutMs: input.commandTimeoutMs,
        signal: input.signal,
      });
    }
  } finally {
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
