/**
 * @file 提供主进程 Git CLI 底层进程执行与无状态仓库查询辅助函数。
 * @implementation 封装安全参数数组执行、远端配置检查、合并冲突解析与工作树定位逻辑。
 * @updated 2026-12-03T23:39:00-06:00
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { GitExecResult } from './types.mjs';

export function execGit(
  cwd: string,
  args: readonly string[],
  options?: { input?: string | Buffer },
): Promise<GitExecResult> {
  return new Promise((resolve) => {
    const child = execFile(
      'git',
      args,
      {
        cwd,
        env: {
          ...process.env,
          LANG: 'C',
          LC_ALL: 'C',
          GIT_EDITOR: 'true',
          GIT_TERMINAL_PROMPT: '0',
        },
        timeout: 60_000,
        maxBuffer: 16 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        const outStr = typeof stdout === 'string' ? stdout : String(stdout ?? '');
        const errStr = typeof stderr === 'string' ? stderr : String(stderr ?? '');
        if (error) {
          const code = typeof error.code === 'number' ? error.code : 1;
          resolve({
            success: false,
            code,
            stdout: outStr,
            stderr: errStr || error.message,
          });
        } else {
          resolve({
            success: true,
            code: 0,
            stdout: outStr,
            stderr: errStr,
          });
        }
      },
    );
    if (options?.input) {
      child.stdin?.on('error', () => {});
      child.stdin?.end(options.input);
    }
  });
}

export async function configuredRemotes(cwd: string) {
  const result = await execGit(cwd, ['remote']);
  return result.success ? result.stdout.split(/\r?\n/u).filter(Boolean) : [];
}

export async function usesStandardTracking(cwd: string, remote: string) {
  const result = await execGit(cwd, ['config', '--get-all', `remote.${remote}.fetch`]);
  return (
    result.success &&
    /^[-a-zA-Z0-9_][a-zA-Z0-9_.-]*$/u.test(remote) &&
    result.stdout.trimEnd() === `+refs/heads/*:refs/remotes/${remote}/*`
  );
}

export function formatMergeTreeConflicts(stdout: string): string {
  const details = stdout.split(/\r?\n/u).slice(1).join('\n').trim();
  return details || 'Merge conflict detected.';
}

export async function findBranchWorktree(
  cwd: string,
  branchRef: string,
): Promise<{ path: string; missing: boolean } | null> {
  const res = await execGit(cwd, ['worktree', 'list', '--porcelain', '-z']);
  if (!res.success) {
    throw new Error(res.stderr.trim() || 'Unable to inspect git worktrees.');
  }
  for (const block of res.stdout.split('\0\0')) {
    if (!block) continue;
    const lines = block.split('\0');
    const path = lines.find((line) => line.startsWith('worktree '))?.slice(9);
    const branch = lines.find((line) => line.startsWith('branch '))?.slice(7);
    if (path && branch === branchRef) {
      const missing =
        lines.some((line) => line === 'prunable' || line.startsWith('prunable ')) ||
        !existsSync(path);
      return { path, missing };
    }
  }
  return null;
}
