/**
 * @file 实现云端会话启动前的 Git Preflight 同步校验。
 * @implementation 校验本地父分支与远端 origin/<parentBranch> 是否存在且完全同步，防止云端 Coding Agent 拉取不到最新基线提交。
 * @updated 2026-12-23T01:05:00+08:00
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { GitPreflightIssue, GitPreflightResult } from '#shared/branch-orchestration/index.js';

const execFileAsync = promisify(execFile);

export interface GitCommandOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type GitCommandRunner = (args: string[], cwd: string) => Promise<GitCommandOutput>;

async function defaultRunGit(args: string[], cwd: string): Promise<GitCommandOutput> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
    });
    return { exitCode: 0, stdout, stderr };
  } catch (error) {
    const err = error as { code?: number; stdout?: string; stderr?: string; message?: string };
    return {
      exitCode: typeof err.code === 'number' ? err.code : 1,
      stdout: err.stdout ?? '',
      stderr: err.stderr ?? err.message ?? 'git command failed',
    };
  }
}

export async function runCloudGitPreflight(options: {
  repoPath: string;
  parentBranch: string;
  remoteName?: string;
  runGit?: GitCommandRunner;
}): Promise<GitPreflightResult> {
  const remoteName = options.remoteName ?? 'origin';
  const parentBranch = options.parentBranch.trim();
  const remoteRef = `${remoteName}/${parentBranch}`;
  const runGit = options.runGit ?? defaultRunGit;
  const issues: GitPreflightIssue[] = [];

  const localRes = await runGit(
    ['rev-parse', '--verify', `refs/heads/${parentBranch}`],
    options.repoPath,
  );
  if (localRes.exitCode !== 0 || !localRes.stdout.trim()) {
    issues.push({
      code: 'LOCAL_BRANCH_MISSING',
      message: `本地父分支 ${parentBranch} 不存在，无法作为云端波次基线。`,
    });
    return {
      ok: false,
      parentBranch,
      remoteRef,
      aheadCount: 0,
      behindCount: 0,
      issues,
    };
  }
  const localHead = localRes.stdout.trim();

  const remoteRes = await runGit(
    ['rev-parse', '--verify', `refs/remotes/${remoteRef}`],
    options.repoPath,
  );
  if (remoteRes.exitCode !== 0 || !remoteRes.stdout.trim()) {
    issues.push({
      code: 'REMOTE_BRANCH_MISSING',
      message: `远端尚未存在 ${remoteRef}，云端会话无法拉取基线代码。`,
      suggestedCommand: `git push -u ${remoteName} ${parentBranch}`,
    });
    return {
      ok: false,
      parentBranch,
      remoteRef,
      localHead,
      aheadCount: 0,
      behindCount: 0,
      issues,
    };
  }
  const remoteHead = remoteRes.stdout.trim();

  const countRes = await runGit(
    [
      'rev-list',
      '--left-right',
      '--count',
      `refs/heads/${parentBranch}...refs/remotes/${remoteRef}`,
    ],
    options.repoPath,
  );
  if (countRes.exitCode !== 0) {
    issues.push({
      code: 'GIT_COMMAND_FAILED',
      message: `无法比较 ${parentBranch} 与 ${remoteRef} 的提交差异：${countRes.stderr.trim() || '未知错误'}`,
    });
    return {
      ok: false,
      parentBranch,
      remoteRef,
      localHead,
      remoteHead,
      aheadCount: 0,
      behindCount: 0,
      issues,
    };
  }

  const [aheadRaw, behindRaw] = countRes.stdout.trim().split(/\s+/);
  const aheadCount = Number.parseInt(aheadRaw ?? '0', 10) || 0;
  const behindCount = Number.parseInt(behindRaw ?? '0', 10) || 0;

  if (aheadCount > 0) {
    issues.push({
      code: 'LOCAL_AHEAD_OF_REMOTE',
      message: `本地 ${parentBranch} 领先 ${remoteRef} ${aheadCount} 个未推送提交，云端将看不到这些改动。`,
      suggestedCommand: `git push ${remoteName} ${parentBranch}`,
    });
  }
  if (behindCount > 0) {
    issues.push({
      code: 'LOCAL_BEHIND_REMOTE',
      message: `本地 ${parentBranch} 落后 ${remoteRef} ${behindCount} 个提交，建议先同步后再建波次。`,
      suggestedCommand: `git pull --ff-only ${remoteName} ${parentBranch}`,
    });
  }

  return {
    ok: issues.length === 0,
    parentBranch,
    remoteRef,
    localHead,
    remoteHead,
    aheadCount,
    behindCount,
    issues,
  };
}
