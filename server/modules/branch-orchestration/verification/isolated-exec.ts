/**
 * @file 提供分支验收与预合并共用的隔离命令执行、worktree 边界校验与受控远端拉取能力。
 * @implementation 封装最小白名单环境变量构建、realpath 重叠目录防穿透校验、受控单分支 git fetch、独立进程组超时/中止强杀命令执行与安全 node_modules 符号链接复用。
 * @updated 2026-12-26T15:00:00+08:00
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { access, lstat, symlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import type { VerificationCommandResult } from '#shared/branch-orchestration/index.js';
import { gitNullDevice } from '#server/infra/platform/path.js';
import { directoriesOverlap } from '#server/modules/git/index.js';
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
