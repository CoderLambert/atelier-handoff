/**
 * @file 提供主进程 Git 提交、回滚、拣选与贮藏（stash）操作服务。
 * @implementation 封装 reset/revert/cherry-pick/commit/amend 以及 stash 列表与读写命令。
 * @updated 2026-12-03T23:39:00-06:00
 */
import type { GitOpResult, GitResetMode, GitStashItem } from '../../../shared/desktop/git.js';
import { execGit } from './exec.mjs';

export async function gitReset(
  cwd: string,
  hash: string,
  mode: GitResetMode,
): Promise<GitOpResult> {
  const res = await execGit(cwd, ['reset', `--${mode}`, hash]);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitRevert(cwd: string, hash: string): Promise<GitOpResult> {
  const res = await execGit(cwd, ['revert', '--no-edit', hash]);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitCherryPick(cwd: string, hash: string): Promise<GitOpResult> {
  const res = await execGit(cwd, ['cherry-pick', hash]);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitCommit(
  cwd: string,
  message: string,
  stageAll?: boolean,
): Promise<GitOpResult> {
  if (stageAll) {
    await execGit(cwd, ['add', '-A']);
  }
  const res = await execGit(cwd, ['commit', '-m', message]);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitAmendCommit(
  cwd: string,
  message: string,
  stageAll?: boolean,
): Promise<GitOpResult> {
  if (stageAll) {
    await execGit(cwd, ['add', '-A']);
  }
  const res = await execGit(cwd, ['commit', '--amend', '-m', message]);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitStashList(cwd: string): Promise<GitStashItem[]> {
  const res = await execGit(cwd, ['stash', 'list', '--format=%gd%x00%gs%x00%cr']);
  if (!res.success || !res.stdout.trim()) {
    return [];
  }
  const lines = res.stdout.trim().split('\n');
  const items: GitStashItem[] = [];
  for (const line of lines) {
    const parts = line.split('\0');
    const id = parts[0] ?? '';
    const message = parts[1] ?? '';
    const date = parts[2] ?? '';
    const idxMatch = id.match(/\d+/);
    const index = idxMatch ? Number(idxMatch[0]) || 0 : 0;
    items.push({ id, index, message, date });
  }
  return items;
}

export async function gitStashPush(cwd: string, message?: string): Promise<GitOpResult> {
  const args = ['stash', 'push'];
  if (message) args.push('-m', message);
  const res = await execGit(cwd, args);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitStashPop(cwd: string, index?: number): Promise<GitOpResult> {
  const args = ['stash', 'pop'];
  if (typeof index === 'number') args.push(`stash@{${index}}`);
  const res = await execGit(cwd, args);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitStashApply(cwd: string, index?: number): Promise<GitOpResult> {
  const args = ['stash', 'apply'];
  if (typeof index === 'number') args.push(`stash@{${index}}`);
  const res = await execGit(cwd, args);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitStashDrop(cwd: string, index?: number): Promise<GitOpResult> {
  const args = ['stash', 'drop'];
  if (typeof index === 'number') args.push(`stash@{${index}}`);
  const res = await execGit(cwd, args);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}
