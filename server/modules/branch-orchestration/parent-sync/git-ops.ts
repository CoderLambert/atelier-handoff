/**
 * @file 父分支同步专用的底层 Git 操作（祖先判定、提交配置校验、目标提交解析、单分支合并与非强推远端）。
 * @implementation 封装隔离 worktree 内 git merge --no-ff、冲突自动 --abort、非强推 git push（禁止交互凭据提示）、本地 ref 安全更新与单分支同步步骤执行。
 * @updated 2026-12-26T15:30:00+08:00
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskCard,
  OrchestrationWave,
  ParentSyncBranchResult,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { gitNullDevice } from '#server/infra/platform/path.js';
import type { LocalGit } from '#server/modules/git/index.js';
import type { LogStreamWriter } from '#server/modules/log-streams/index.js';
import { isValidGitRefName } from '../git/ref.js';
import { fetchRemoteBranch } from '../verification/isolated-exec.js';
import { recordWaveEvent } from '../wave/timeline.js';

const execFileAsync = promisify(execFile);
const USER_COMMIT_OPTIONS = { userCommitConfig: true } as const;
const DEFAULT_PUSH_TIMEOUT_MS = 60_000;

export async function assertSyncCommitConfigReady(
  git: LocalGit,
  signal?: AbortSignal,
): Promise<void> {
  const settings = { ...USER_COMMIT_OPTIONS, signal };
  const signing = await git.text(['config', '--type=bool', '--get', 'commit.gpgSign'], {
    ...settings,
    allowExit: [1],
  });
  if (signing.trim() === 'true') {
    throw new AppError(
      'GIT_COMMIT_SIGNING',
      '当前 Git 配置要求签名，请使用本机 Git 完成同步合并。',
      409,
    );
  }
  const identityFlags = ['-c', 'user.useConfigOnly=true'];
  try {
    await Promise.all(
      ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].map((key) =>
        git.text([...identityFlags, 'var', key], settings),
      ),
    );
  } catch (error) {
    if (error instanceof AppError && error.code === 'GIT_COMMAND_FAILED') {
      throw new AppError('GIT_COMMIT_IDENTITY', '请为本机 Git 配置提交者姓名和邮箱。', 409);
    }
    throw error;
  }
}

export async function isAncestor(
  git: LocalGit,
  ancestor: string,
  descendant: string,
): Promise<boolean> {
  if (ancestor === descendant) return true;
  try {
    await git.run(['merge-base', '--is-ancestor', ancestor, descendant]);
    return true;
  } catch {
    return false;
  }
}

export async function pushHeadToRemoteBranch(options: {
  worktreePath: string;
  remoteName: string;
  remoteBranchName: string;
  signal?: AbortSignal;
}): Promise<void> {
  const { worktreePath, remoteName, remoteBranchName, signal } = options;
  if (!isValidGitRefName(remoteName) || !isValidGitRefName(remoteBranchName)) {
    throw new AppError('GIT_INVALID_BRANCH', `无效的远端或分支名称：${remoteBranchName}`, 400);
  }
  await execFileAsync(
    'git',
    [
      '-C',
      worktreePath,
      '-c',
      `core.hooksPath=${gitNullDevice}`,
      '-c',
      'core.fsmonitor=false',
      'push',
      '--end-of-options',
      remoteName,
      `HEAD:refs/heads/${remoteBranchName}`,
    ],
    {
      timeout: DEFAULT_PUSH_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
      signal,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GCM_INTERACTIVE: 'never',
      },
    },
  );
}

export async function resolveTargetCommit(
  git: LocalGit,
  repoPath: string,
  branchName: string,
  remoteName: string,
  preferRemote: boolean,
  signal?: AbortSignal,
): Promise<string> {
  if (preferRemote) {
    await fetchRemoteBranch({ repoPath, remoteName, branchName, signal }).catch(() => undefined);
    const remoteOid = await git.oid(`refs/remotes/${remoteName}/${branchName}`);
    if (remoteOid) return remoteOid;
  }
  const localOid = await git.oid(`refs/heads/${branchName}`);
  if (localOid) return localOid;
  const fallbackRemote = await git.oid(`refs/remotes/${remoteName}/${branchName}`);
  if (fallbackRemote) return fallbackRemote;
  throw new AppError(
    'GIT_BRANCH_NOT_FOUND',
    `找不到待同步子分支 ${branchName}（本地与 ${remoteName}/${branchName} 均不存在）。`,
    404,
  );
}

export async function syncSingleTaskBranch(options: {
  git: LocalGit;
  wtGit: LocalGit;
  repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  writer: LogStreamWriter;
  repoPath: string;
  worktreePath: string;
  wave: OrchestrationWave;
  task: BranchTaskCard;
  stepIndex: number;
  totalSteps: number;
  parentHead: string;
  remoteName: string;
  pushRemote: boolean;
  now: () => string;
}): Promise<{ readonly entry: ParentSyncBranchResult; readonly synced: boolean }> {
  const {
    git,
    wtGit,
    repo,
    writer,
    repoPath,
    worktreePath,
    wave,
    task,
    stepIndex,
    totalSteps,
    parentHead,
    remoteName,
    pushRemote,
    now,
  } = options;

  const targetBranch = (task.cloudBinding?.remoteBranchName ?? task.branchName).trim();
  writer.appendLine(
    `\n==> [${stepIndex + 1}/${totalSteps}] Syncing ${wave.parentBranch} into ${targetBranch}`,
  );

  try {
    if (!isValidGitRefName(targetBranch)) {
      throw new AppError('GIT_INVALID_BRANCH', `分支名包含非法 Git 引用字符：${targetBranch}`, 400);
    }
    const targetHead = await resolveTargetCommit(
      git,
      repoPath,
      targetBranch,
      remoteName,
      pushRemote,
      writer.signal,
    );

    if (await isAncestor(git, parentHead, targetHead)) {
      writer.appendLine(
        `  [UP-TO-DATE] ${targetBranch} (${targetHead.slice(0, 8)}) already contains ${parentHead.slice(0, 8)}`,
      );
      writer.finishStep(stepIndex, { status: 'succeeded' });
      return {
        synced: false,
        entry: {
          taskId: task.id,
          branchName: targetBranch,
          ok: true,
          alreadyUpToDate: true,
          mergedCommit: targetHead,
          pushed: false,
          conflictedFiles: [],
        },
      };
    }

    await wtGit.run(['checkout', '--detach', targetHead], { signal: writer.signal });
    try {
      await wtGit.run(
        [
          '-c',
          'user.useConfigOnly=true',
          'merge',
          '--no-ff',
          '--no-gpg-sign',
          '--no-edit',
          '-m',
          `chore(wave): sync ${wave.parentBranch} into ${targetBranch}`,
          '--end-of-options',
          parentHead,
        ],
        { ...USER_COMMIT_OPTIONS, signal: writer.signal },
      );
    } catch (mergeError) {
      const conflictOut = await wtGit
        .text(['diff', '--name-only', '--diff-filter=U'])
        .catch(() => '');
      const conflictedFiles = conflictOut
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      await wtGit.run(['merge', '--abort']).catch(() => undefined);
      const msg = mergeError instanceof Error ? mergeError.message : String(mergeError);
      writer.appendLine(`  [CONFLICT] ${targetBranch}: ${conflictedFiles.join(', ') || msg}`);
      writer.finishStep(stepIndex, { status: 'failed' });
      recordWaveEvent(repo, {
        waveId: wave.id,
        taskId: task.id,
        category: 'git',
        kind: 'parent_sync_conflict',
        actor: 'system',
        title: `父分支同步冲突：${targetBranch}`,
        summary: conflictedFiles.length > 0 ? `冲突文件：${conflictedFiles.join(', ')}` : msg,
        commitSha: parentHead,
        logStreamId: writer.streamId,
        createdAt: now(),
      });
      return {
        synced: false,
        entry: {
          taskId: task.id,
          branchName: targetBranch,
          ok: false,
          conflictedFiles,
          error: msg,
        },
      };
    }

    const newCommit = await wtGit.oid('HEAD');
    if (!newCommit) {
      throw new AppError('GIT_SYNC_NO_HEAD', `无法读取 ${targetBranch} 合并后的提交。`, 500);
    }
    if (pushRemote) {
      writer.appendLine(
        `  Pushing ${newCommit.slice(0, 8)} to ${remoteName}/${targetBranch} (non-force)...`,
      );
      await pushHeadToRemoteBranch({
        worktreePath,
        remoteName,
        remoteBranchName: targetBranch,
        signal: writer.signal,
      });
    } else {
      const localRef = `refs/heads/${targetBranch}`;
      if ((await git.oid(localRef)) === targetHead) {
        await git.run(['update-ref', localRef, newCommit, targetHead]);
      }
    }

    const syncedAt = now();
    const latestTask = repo.getTask(wave.id, task.id) ?? task;
    repo.upsertTask({
      ...latestTask,
      gitState: {
        remoteBranchExists: latestTask.gitState?.remoteBranchExists ?? pushRemote,
        latestCommit: newCommit,
        aheadOfParent: (latestTask.gitState?.aheadOfParent ?? 0) + 1,
        behindParent: 0,
        outOfScopeFiles: latestTask.gitState?.outOfScopeFiles ?? [],
        lastFetchedAt: syncedAt,
      },
      updatedAt: syncedAt,
    });
    writer.appendLine(`  [SYNCED] ${targetBranch} -> ${newCommit.slice(0, 8)}`);
    writer.finishStep(stepIndex, { status: 'succeeded' });
    recordWaveEvent(repo, {
      waveId: wave.id,
      taskId: task.id,
      category: 'git',
      kind: 'parent_synced',
      actor: 'system',
      title: `已同步父分支 ${wave.parentBranch} 至 ${targetBranch}`,
      summary: `新提交 ${newCommit.slice(0, 8)}（基于父分支 ${parentHead.slice(0, 8)}）`,
      commitSha: newCommit,
      logStreamId: writer.streamId,
      createdAt: syncedAt,
    });
    return {
      synced: true,
      entry: {
        taskId: task.id,
        branchName: targetBranch,
        ok: true,
        mergedCommit: newCommit,
        pushed: pushRemote,
        conflictedFiles: [],
      },
    };
  } catch (taskError) {
    if (writer.signal.aborted) throw taskError;
    const msg = taskError instanceof Error ? taskError.message : String(taskError);
    writer.appendLine(`  [ERROR] ${targetBranch}: ${msg}`);
    writer.finishStep(stepIndex, { status: 'failed' });
    recordWaveEvent(repo, {
      waveId: wave.id,
      taskId: task.id,
      category: 'git',
      kind: 'parent_sync_failed',
      actor: 'system',
      title: `父分支同步失败：${targetBranch}`,
      summary: msg,
      commitSha: parentHead,
      logStreamId: writer.streamId,
      createdAt: now(),
    });
    return {
      synced: false,
      entry: {
        taskId: task.id,
        branchName: targetBranch,
        ok: false,
        conflictedFiles: [],
        error: msg,
      },
    };
  }
}
