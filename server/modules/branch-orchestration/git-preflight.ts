/**
 * @file 实现云端会话启动前的 Git Preflight 同步校验。
 * @implementation 复用 hardened LocalGit（受限环境、禁 hooks、禁交互、超时控制）校验本地父分支与远端 origin/<parentBranch> 的存在性与精确同步状态；对非 Git 目录、非法分支名或异常 rev-list 输出统一 fail-closed 返回 GIT_COMMAND_FAILED。
 * @updated 2026-12-23T01:30:00+08:00
 */
import type { GitPreflightIssue, GitPreflightResult } from '#shared/branch-orchestration/index.js';
import { LocalGit } from '#server/modules/git/git-cli.js';

export interface GitCommandOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type GitCommandRunner = (args: string[], cwd: string) => Promise<GitCommandOutput>;

const safeGitRefToken = /^[^\s\0]+$/;
const revListCountPattern = /^\s*(\d+)\s+(\d+)\s*$/;

function createLocalGitRunner(git: LocalGit): GitCommandRunner {
  return async (args) => {
    try {
      const stdout = await git.text(args);
      return { exitCode: 0, stdout, stderr: '' };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'git command failed';
      return { exitCode: 1, stdout: '', stderr: message };
    }
  };
}

function isValidRefToken(value: string): boolean {
  return value.length > 0 && !value.startsWith('-') && safeGitRefToken.test(value);
}

export async function runCloudGitPreflight(options: {
  repoPath: string;
  parentBranch: string;
  remoteName?: string;
  runGit?: GitCommandRunner;
}): Promise<GitPreflightResult> {
  const remoteName = (options.remoteName ?? 'origin').trim();
  const parentBranch = options.parentBranch.trim();
  const remoteRef = `${remoteName || 'origin'}/${parentBranch || '(empty)'}`;
  const issues: GitPreflightIssue[] = [];

  if (!isValidRefToken(parentBranch) || !isValidRefToken(remoteName)) {
    issues.push({
      code: 'GIT_COMMAND_FAILED',
      message: '父分支或远端名称无效，无法执行 Git Preflight 校验。',
    });
    return {
      ok: false,
      parentBranch: parentBranch || '(empty)',
      remoteRef,
      aheadCount: 0,
      behindCount: 0,
      issues,
    };
  }

  let runGit = options.runGit;
  if (!runGit) {
    try {
      runGit = createLocalGitRunner(await LocalGit.open(options.repoPath));
    } catch (error) {
      issues.push({
        code: 'GIT_COMMAND_FAILED',
        message: error instanceof Error ? error.message : '无法打开本地 Git 仓库。',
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
  }

  const localRes = await runGit(
    ['rev-parse', '--verify', '--end-of-options', `refs/heads/${parentBranch}`],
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
    ['rev-parse', '--verify', '--end-of-options', `refs/remotes/${remoteRef}`],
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
      '--end-of-options',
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

  const match = revListCountPattern.exec(countRes.stdout);
  if (!match) {
    issues.push({
      code: 'GIT_COMMAND_FAILED',
      message: `无法解析 ${parentBranch} 与 ${remoteRef} 的提交计数输出。`,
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

  const aheadCount = Number.parseInt(match[1] ?? '', 10);
  const behindCount = Number.parseInt(match[2] ?? '', 10);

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
