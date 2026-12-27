/**
 * @file 实现基于受管工作树根目录的本地分支 worktree 创建、复用与安全清理执行器。
 * @implementation 强制校验 worktreeRoot 与项目仓库目录无重叠、分支名合法，通过禁用 hooks/fsmonitor 的受控 git worktree 命令在 <worktreeRoot>/orchestration/<waveId>/<slug> 下创建或复用独立工作树，并按需安全复用 node_modules 符号链接。
 * @updated 2026-12-26T18:10:00-08:00
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import { gitNullDevice } from '#server/infra/platform/path.js';
import { isValidGitRefName } from '../git/ref.js';
import {
  assertIsolatedWorktreeRoot,
  linkRepoNodeModulesIfReusable,
} from '../verification/isolated-exec.js';
import type {
  LocalWorktreeExecutor,
  LocalWorktreeProvisionInput,
  LocalWorktreeProvisionResult,
} from './types.js';

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 60_000;

function sanitizeSlug(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

function buildWorktreeId(waveId: string, taskId: string, branchName: string): string {
  const digest = createHash('sha256')
    .update(`${waveId}\0${taskId}\0${branchName}`)
    .digest('hex')
    .slice(0, 12);
  return `wt-${sanitizeSlug(taskId, 'task')}-${digest}`;
}

async function runHardenedGit(
  cwd: string,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<string> {
  const { stdout } = await execFileAsync(
    'git',
    [
      '-c',
      `core.hooksPath=${gitNullDevice}`,
      '-c',
      'core.fsmonitor=false',
      '-c',
      'submodule.recurse=false',
      ...args,
    ],
    {
      cwd,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 2 * 1024 * 1024,
      signal,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
      },
    },
  );
  return stdout.trim();
}

async function localBranchExists(
  repoPath: string,
  branchName: string,
  signal?: AbortSignal,
): Promise<boolean> {
  try {
    await runHardenedGit(
      repoPath,
      ['show-ref', '--verify', '--quiet', `refs/heads/${branchName}`],
      signal,
    );
    return true;
  } catch {
    return false;
  }
}

export function createLocalWorktreeExecutor(): LocalWorktreeExecutor {
  return {
    async provisionWorktree(
      input: LocalWorktreeProvisionInput,
    ): Promise<LocalWorktreeProvisionResult> {
      const branchName = input.branchName.trim();
      if (!isValidGitRefName(branchName)) {
        throw new AppError('GIT_INVALID_BRANCH', `无效的本地分支名称：${input.branchName}`, 400);
      }

      const baseRef = input.baseRef.trim();
      if (!baseRef || (!isValidGitRefName(baseRef) && !/^[0-9a-f]{7,64}$/i.test(baseRef))) {
        throw new AppError('GIT_REF_INVALID', `无效的基线引用：${input.baseRef}`, 400);
      }

      const safeRoot = assertIsolatedWorktreeRoot(input.repoPath, input.worktreeRoot);
      const waveSlug = sanitizeSlug(input.waveId, 'wave');
      const worktreeId = buildWorktreeId(input.waveId, input.taskId, branchName);
      const waveDir = join(safeRoot, 'orchestration', waveSlug);
      const worktreePath = join(waveDir, worktreeId);

      // Reuse existing initialized worktree directory if it is already checked out on the target branch
      if (existsSync(join(worktreePath, '.git'))) {
        const currentBranch = await runHardenedGit(
          worktreePath,
          ['rev-parse', '--abbrev-ref', 'HEAD'],
          input.signal,
        ).catch(() => '');
        if (currentBranch === branchName) {
          const headCommit = await runHardenedGit(
            worktreePath,
            ['rev-parse', 'HEAD'],
            input.signal,
          );
          if (input.linkNodeModules) {
            await linkRepoNodeModulesIfReusable(input.repoPath, worktreePath, false);
          }
          return {
            status: 'reused',
            worktreeId,
            worktreePath,
            baseCommit: headCommit,
          };
        }
      }

      await mkdir(waveDir, { recursive: true, mode: 0o700 });
      const branchExists = await localBranchExists(input.repoPath, branchName, input.signal);

      if (branchExists) {
        await runHardenedGit(
          input.repoPath,
          ['worktree', 'add', worktreePath, branchName],
          input.signal,
        );
      } else {
        if (!input.createBranchIfMissing) {
          throw new AppError(
            'LOCAL_BRANCH_MISSING',
            `本地分支 ${branchName} 不存在，且未允许自动从基线创建。`,
            409,
          );
        }
        await runHardenedGit(
          input.repoPath,
          ['worktree', 'add', '-b', branchName, worktreePath, baseRef],
          input.signal,
        );
      }

      if (input.linkNodeModules) {
        await linkRepoNodeModulesIfReusable(input.repoPath, worktreePath, false);
      }

      const headCommit = await runHardenedGit(worktreePath, ['rev-parse', 'HEAD'], input.signal);
      return {
        status: 'launched',
        worktreeId,
        worktreePath,
        baseCommit: headCommit,
      };
    },

    async removeWorktree(options): Promise<void> {
      const safeRoot = assertIsolatedWorktreeRoot(options.repoPath, options.worktreeRoot);
      const orchestrationRoot = resolve(safeRoot, 'orchestration');
      const targetPath = resolve(options.worktreePath);
      const rel = relative(orchestrationRoot, targetPath);
      if (
        !rel ||
        rel === '..' ||
        rel.startsWith('..' + '/') ||
        rel.startsWith('..' + '\\') ||
        isAbsolute(rel)
      ) {
        throw new AppError(
          'WORKTREE_PATH_OUT_OF_BOUNDS',
          '拒绝清理托管 orchestration 目录之外的工作树路径。',
          400,
        );
      }
      try {
        await runHardenedGit(
          options.repoPath,
          ['worktree', 'remove', '--force', targetPath],
          options.signal,
        );
      } catch {
        await rm(targetPath, { recursive: true, force: true });
        await runHardenedGit(options.repoPath, ['worktree', 'prune'], options.signal).catch(
          () => undefined,
        );
      }
    },
  };
}
