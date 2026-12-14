/**
 * @file 提供主进程 Git 仓库状态检测与提交统计查询服务。
 * @implementation 解析分支状态、ahead/behind 计数、进行中操作标记与指定提交的变更统计；仅对明确非仓库错误抛 NotAGitRepositoryError，并提供 getGitRepoStatusOrNull 供 IPC 层归一为 null。
 * @updated 2026-12-14T17:40:00+08:00
 */
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { GitCommitStats, GitRepoStatus, RepoState } from '#shared/desktop/git.js';
import { execGit } from './exec.mjs';

/**
 * cwd 不在任何 Git 工作树内时抛出。
 * 这是打开普通文件夹时的预期情况，IPC 层据此返回 null，而非按处理器异常打印堆栈。
 */
export class NotAGitRepositoryError extends Error {
  constructor(message = 'Not a git repository.') {
    super(message);
    this.name = 'NotAGitRepositoryError';
  }
}

const NOT_A_GIT_REPO_RE = /not a git repository/i;

export async function getGitRepoStatusOrNull(cwd: string): Promise<GitRepoStatus | null> {
  try {
    return await getGitRepoStatus(cwd);
  } catch (err) {
    // 打开非 Git 目录是常规情况：返回 null 让前端走非仓库空态，避免主进程打印处理器异常。
    if (err instanceof NotAGitRepositoryError) return null;
    throw err;
  }
}

export async function getGitRepoStatus(cwd: string): Promise<GitRepoStatus> {
  const dirRes = await execGit(cwd, ['rev-parse', '--git-dir']);
  if (!dirRes.success) {
    const message = dirRes.stderr.trim();
    if (NOT_A_GIT_REPO_RE.test(message)) {
      throw new NotAGitRepositoryError(message);
    }
    throw new Error(message || 'Unable to inspect git repository.');
  }
  const rawGitDir = dirRes.stdout.trim();
  const gitDir = isAbsolute(rawGitDir) ? rawGitDir : join(cwd, rawGitDir);

  let repoState: RepoState = 'NORMAL';
  if (existsSync(join(gitDir, 'rebase-merge')) || existsSync(join(gitDir, 'rebase-apply'))) {
    repoState = 'REBASING';
  } else if (existsSync(join(gitDir, 'MERGE_HEAD'))) {
    repoState = 'MERGING';
  } else if (existsSync(join(gitDir, 'CHERRY_PICK_HEAD'))) {
    repoState = 'CHERRY_PICKING';
  } else {
    const symRes = await execGit(cwd, ['symbolic-ref', '-q', 'HEAD']);
    if (!symRes.success) {
      repoState = 'DETACHED';
    }
  }

  let currentBranch = 'HEAD';
  if (repoState !== 'DETACHED') {
    const symRes = await execGit(cwd, ['symbolic-ref', '--short', 'HEAD']);
    if (symRes.success && symRes.stdout.trim()) {
      currentBranch = symRes.stdout.trim();
    } else {
      const bRes = await execGit(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
      if (bRes.success && bRes.stdout.trim()) {
        currentBranch = bRes.stdout.trim();
      }
    }
  } else {
    const shaRes = await execGit(cwd, ['rev-parse', '--short', 'HEAD']);
    if (shaRes.success && shaRes.stdout.trim()) {
      currentBranch = shaRes.stdout.trim();
    }
  }

  const upRes = await execGit(cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  const upstream = upRes.success && upRes.stdout.trim() ? upRes.stdout.trim() : null;

  let ahead = 0;
  let behind = 0;
  if (upstream) {
    const countRes = await execGit(cwd, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
    if (countRes.success) {
      const parts = countRes.stdout.trim().split(/\s+/);
      const first = parts[0];
      const second = parts[1];
      ahead = first !== undefined ? Number(first) || 0 : 0;
      behind = second !== undefined ? Number(second) || 0 : 0;
    }
  }

  const statusRes = await execGit(cwd, ['--no-optional-locks', 'status', '--porcelain']);
  const isDirty = statusRes.success && statusRes.stdout.trim().length > 0;

  const conflicts = new Set<string>();
  const diffRes = await execGit(cwd, [
    '--no-optional-locks',
    'diff',
    '--name-only',
    '--diff-filter=U',
  ]);
  if (diffRes.success && diffRes.stdout.trim()) {
    for (const file of diffRes.stdout.trim().split('\n')) {
      const trimmed = file.trim();
      if (trimmed) conflicts.add(trimmed);
    }
  }
  if (statusRes.success && statusRes.stdout.trim()) {
    for (const line of statusRes.stdout.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const code = trimmed.slice(0, 2);
      if (['UU', 'AA', 'UD', 'DU', 'DD', 'AU', 'UA'].includes(code)) {
        const filePath = trimmed.slice(2).trim();
        if (filePath) conflicts.add(filePath);
      }
    }
  }

  return {
    currentBranch,
    upstream,
    ahead,
    behind,
    isDirty,
    repoState,
    conflictFiles: Array.from(conflicts),
  };
}

export async function getGitCommitStats(cwd: string, hash: string): Promise<GitCommitStats> {
  const res = await execGit(cwd, ['show', '--shortstat', '--format=%B', hash]);
  if (!res.success) {
    throw new Error(res.stderr.trim() || `Failed to read commit stats for ${hash}`);
  }
  const lines = res.stdout.trim().split('\n');
  const statRegex =
    /(\d+)\s+files?\s+changed(?:,\s+(\d+)\s+insertions?\(\+\))?(?:,\s+(\d+)\s+deletions?\(-\))?/;

  let filesChanged = 0;
  let insertions = 0;
  let deletions = 0;
  let bodyLines = lines;

  const lastLine = lines[lines.length - 1];
  if (lastLine !== undefined) {
    const match = statRegex.exec(lastLine);
    if (match) {
      filesChanged = match[1] !== undefined ? Number(match[1]) || 0 : 0;
      insertions = match[2] !== undefined ? Number(match[2]) || 0 : 0;
      deletions = match[3] !== undefined ? Number(match[3]) || 0 : 0;
      bodyLines = lines.slice(0, -1);
    }
  }

  return {
    hash,
    body: bodyLines.join('\n').trim(),
    filesChanged,
    insertions,
    deletions,
  };
}
