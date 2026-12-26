/**
 * @file 实现父分支最新提交向活跃子分支的一键流式同步（隔离临时 worktree 内 git merge --no-ff + 非强推远端）。
 * @implementation 严守三项硬约束：绝不污染主工作区、绝不 force-push 改写云端历史、遇冲突自动 git merge --abort 并记录冲突文件清单；同步过程通过通用 LogStreamService 实时推送，并支持同步完成后可选触发自动复验。
 * @updated 2026-12-26T16:50:00+08:00
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskCard,
  BranchWaveDetail,
  OrchestrationWave,
  ParentSyncStatus,
  StartSyncParentRequest,
  StartSyncParentResponse,
  ParentSyncBranchResult,
  WaveParentSyncSnapshot,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { gitNullDevice } from '#server/infra/platform/path.js';
import { LocalGit } from '#server/modules/git/index.js';
import type { LogStreamService } from '#server/modules/log-streams/index.js';
import { isValidGitRefName } from '../git/ref.js';
import { assertIsolatedWorktreeRoot, fetchRemoteBranch } from '../verification/preview-runner.js';
import { recordWaveEvent } from '../wave/timeline.js';

const execFileAsync = promisify(execFile);
const USER_COMMIT_OPTIONS = { userCommitConfig: true } as const;
const DEFAULT_PUSH_TIMEOUT_MS = 60_000;

export interface WaveParentSyncCoordinatorDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly logStreams: LogStreamService;
  readonly requireProjectRoot: (projectId: string) => string;
  readonly requireWorktreeRoot: () => string;
  readonly requireWave: (projectId: string, waveId: string) => OrchestrationWave;
  readonly buildWaveDetail: (wave: OrchestrationWave) => BranchWaveDetail;
  readonly startVerifyTask: (projectId: string, waveId: string, taskId: string) => unknown;
  readonly withHeavyOp: <T>(projectId: string, fn: () => Promise<T>) => Promise<T>;
  readonly onMutation?: (projectId: string, waveId: string, reason: string) => void;
  readonly now: () => string;
}

async function assertCommitConfigReady(git: LocalGit, signal?: AbortSignal): Promise<void> {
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

async function isAncestor(git: LocalGit, ancestor: string, descendant: string): Promise<boolean> {
  if (ancestor === descendant) return true;
  try {
    await git.run(['merge-base', '--is-ancestor', ancestor, descendant]);
    return true;
  } catch {
    return false;
  }
}

async function pushHeadToRemoteBranch(options: {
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

async function resolveTargetCommit(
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

export async function computeParentSyncStatus(
  repoPath: string,
  wave: OrchestrationWave,
  tasks: readonly BranchTaskCard[],
): Promise<ParentSyncStatus | null> {
  try {
    const git = await LocalGit.open(repoPath);
    const parentHead = await git.oid(`refs/heads/${wave.parentBranch}`);
    if (!parentHead) return null;

    const outdatedTaskIds: string[] = [];
    for (const task of tasks) {
      if (task.status === 'merged' || task.status === 'closed') continue;
      const candidateCommit = task.gitState?.latestCommit ?? task.baseCommit;
      if (!candidateCommit) continue;
      if (candidateCommit === parentHead) continue;
      const upToDate = await isAncestor(git, parentHead, candidateCommit).catch(() => false);
      if (!upToDate) {
        outdatedTaskIds.push(task.id);
      }
    }

    return {
      parentHead,
      outdatedTaskIds,
    };
  } catch {
    return null;
  }
}

export function createWaveParentSyncCoordinator(deps: WaveParentSyncCoordinatorDeps) {
  const syncStatusCache = new Map<string, ParentSyncStatus>();
  const latestSyncSnapshots = new Map<string, WaveParentSyncSnapshot>();
  const inFlightSyncs = new Map<
    string,
    { readonly streamId: string; readonly promise: Promise<void> }
  >();

  function getCachedParentSyncStatus(waveId: string): ParentSyncStatus | undefined {
    return syncStatusCache.get(waveId);
  }

  function getLatestParentSyncSnapshot(waveId: string): WaveParentSyncSnapshot | undefined {
    return latestSyncSnapshots.get(waveId);
  }

  function clearWaveSyncState(waveId: string): void {
    syncStatusCache.delete(waveId);
    latestSyncSnapshots.delete(waveId);
  }

  async function refreshParentSyncStatus(
    projectId: string,
    waveId: string,
  ): Promise<ParentSyncStatus | null> {
    const repoPath = deps.requireProjectRoot(projectId);
    const wave = deps.requireWave(projectId, waveId);
    const tasks = deps.repo.listTasksByWave(wave.id);
    const status = await computeParentSyncStatus(repoPath, wave, tasks);
    if (status) {
      syncStatusCache.set(wave.id, status);
    }
    return status;
  }

  function startSyncParentToSubBranches(
    projectId: string,
    waveId: string,
    input: StartSyncParentRequest = { pushRemote: true, reverifyAfterSync: false },
  ): StartSyncParentResponse {
    const repoPath = deps.requireProjectRoot(projectId);
    const worktreeRoot = deps.requireWorktreeRoot();
    const wave = deps.requireWave(projectId, waveId);

    const existing = inFlightSyncs.get(wave.id);
    if (existing) {
      const meta = deps.logStreams.getMeta(existing.streamId);
      if (!meta) {
        throw new AppError('LOG_STREAM_NOT_FOUND', '无法读取父分支同步日志流元数据。', 500);
      }
      return {
        waveId: wave.id,
        streamId: existing.streamId,
        alreadyRunning: true,
        stream: meta,
        detail: deps.buildWaveDetail(wave),
      };
    }

    const remoteName = (input.remoteName ?? 'origin').trim();
    if (!isValidGitRefName(remoteName) || !isValidGitRefName(wave.parentBranch)) {
      throw new AppError('GIT_INVALID_BRANCH', `无效的父分支或远端名称：${wave.parentBranch}`, 400);
    }

    const allTasks = deps.repo.listTasksByWave(wave.id);
    const requestedSet = input.taskIds ? new Set(input.taskIds) : null;
    const targets = allTasks.filter((task) => {
      if (task.status === 'merged' || task.status === 'closed') return false;
      if (requestedSet !== null) return requestedSet.has(task.id);
      return true;
    });

    if (targets.length === 0) {
      throw new AppError('BRANCH_NO_SYNC_TARGETS', '当前波次没有需要同步的活跃子分支。', 409);
    }

    const startedAt = deps.now();
    const writer = deps.logStreams.create({
      projectId,
      scopeKind: 'branch-wave-parent-sync',
      scopeId: wave.id,
      title: `同步父分支 ${wave.parentBranch} → 子分支`,
      subtitle: `${targets.length} 个分支`,
      steps: targets.map((task) => ({
        id: `sync-${task.id}`,
        label: `${task.branchName} (${task.title})`,
        command: `git merge --no-ff ${wave.parentBranch}${input.pushRemote ? ` && git push ${remoteName}` : ''}`,
      })),
    });

    const initialSnapshot: WaveParentSyncSnapshot = {
      waveId: wave.id,
      streamId: writer.streamId,
      status: 'running',
      parentBranch: wave.parentBranch,
      results: [],
      startedAt,
    };
    latestSyncSnapshots.set(wave.id, initialSnapshot);
    deps.onMutation?.(projectId, wave.id, 'parent_sync_started');

    const promise = deps
      .withHeavyOp(projectId, async () => {
        const safeWorktreeRoot = assertIsolatedWorktreeRoot(repoPath, worktreeRoot);
        const orchestrationDir = join(safeWorktreeRoot, 'branch-orchestration');
        const worktreePath = join(orchestrationDir, `parent-sync-${randomUUID()}`);
        await mkdir(orchestrationDir, { recursive: true, mode: 0o700 });

        const results: ParentSyncBranchResult[] = [];
        const syncedTaskIds: string[] = [];
        let parentHead: string | undefined;
        let worktreeAdded = false;

        let finalSnapshot: WaveParentSyncSnapshot | null = null;
        try {
          const git = await LocalGit.open(repoPath);
          await assertCommitConfigReady(git, writer.signal);

          const resolvedParentHead = await git.oid(`refs/heads/${wave.parentBranch}`);
          if (!resolvedParentHead) {
            throw new AppError('GIT_BASE_MISSING', `找不到本地父分支：${wave.parentBranch}`, 409);
          }
          parentHead = resolvedParentHead;
          writer.appendLine(
            `==> Parent branch ${wave.parentBranch} @ ${parentHead.slice(0, 8)} (isolated temp worktree, --no-ff, no force-push)`,
          );

          await git.run(['worktree', 'add', '--detach', worktreePath, parentHead], {
            signal: writer.signal,
          });
          worktreeAdded = true;
          const wtGit = await LocalGit.open(worktreePath);

          for (let i = 0; i < targets.length; i += 1) {
            const task = targets[i];
            if (!task) continue;
            writer.signal.throwIfAborted();
            writer.startStep(i);

            const targetBranch = (task.cloudBinding?.remoteBranchName ?? task.branchName).trim();
            writer.appendLine(
              `\n==> [${i + 1}/${targets.length}] Syncing ${wave.parentBranch} into ${targetBranch}`,
            );

            try {
              if (!isValidGitRefName(targetBranch)) {
                throw new AppError(
                  'GIT_INVALID_BRANCH',
                  `分支名包含非法 Git 引用字符：${targetBranch}`,
                  400,
                );
              }
              const targetHead = await resolveTargetCommit(
                git,
                repoPath,
                targetBranch,
                remoteName,
                input.pushRemote,
                writer.signal,
              );

              if (await isAncestor(git, parentHead, targetHead)) {
                writer.appendLine(
                  `  [UP-TO-DATE] ${targetBranch} (${targetHead.slice(0, 8)}) already contains ${parentHead.slice(0, 8)}`,
                );
                const entry: ParentSyncBranchResult = {
                  taskId: task.id,
                  branchName: targetBranch,
                  ok: true,
                  alreadyUpToDate: true,
                  mergedCommit: targetHead,
                  pushed: false,
                  conflictedFiles: [],
                };
                results.push(entry);
                writer.finishStep(i, { status: 'succeeded' });
                continue;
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
                writer.appendLine(
                  `  [CONFLICT] ${targetBranch}: ${conflictedFiles.join(', ') || msg}`,
                );
                const entry: ParentSyncBranchResult = {
                  taskId: task.id,
                  branchName: targetBranch,
                  ok: false,
                  conflictedFiles,
                  error: msg,
                };
                results.push(entry);
                writer.finishStep(i, { status: 'failed' });
                recordWaveEvent(deps.repo, {
                  waveId: wave.id,
                  taskId: task.id,
                  category: 'git',
                  kind: 'parent_sync_conflict',
                  actor: 'system',
                  title: `父分支同步冲突：${targetBranch}`,
                  summary:
                    conflictedFiles.length > 0 ? `冲突文件：${conflictedFiles.join(', ')}` : msg,
                  commitSha: parentHead,
                  logStreamId: writer.streamId,
                  createdAt: deps.now(),
                });
                continue;
              }

              const newCommit = await wtGit.oid('HEAD');
              if (!newCommit) {
                throw new AppError(
                  'GIT_SYNC_NO_HEAD',
                  `无法读取 ${targetBranch} 合并后的提交。`,
                  500,
                );
              }

              if (input.pushRemote) {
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
                const existingLocal = await git.oid(localRef);
                if (existingLocal === targetHead) {
                  await git.run(['update-ref', localRef, newCommit, targetHead]);
                }
              }

              const syncedAt = deps.now();
              const latestTask = deps.repo.getTask(wave.id, task.id) ?? task;
              deps.repo.upsertTask({
                ...latestTask,
                gitState: {
                  remoteBranchExists: latestTask.gitState?.remoteBranchExists ?? input.pushRemote,
                  latestCommit: newCommit,
                  aheadOfParent: (latestTask.gitState?.aheadOfParent ?? 0) + 1,
                  behindParent: 0,
                  outOfScopeFiles: latestTask.gitState?.outOfScopeFiles ?? [],
                  lastFetchedAt: syncedAt,
                },
                updatedAt: syncedAt,
              });

              writer.appendLine(`  [SYNCED] ${targetBranch} -> ${newCommit.slice(0, 8)}`);
              const entry: ParentSyncBranchResult = {
                taskId: task.id,
                branchName: targetBranch,
                ok: true,
                mergedCommit: newCommit,
                pushed: input.pushRemote,
                conflictedFiles: [],
              };
              results.push(entry);
              syncedTaskIds.push(task.id);
              writer.finishStep(i, { status: 'succeeded' });

              recordWaveEvent(deps.repo, {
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
            } catch (taskError) {
              if (writer.signal.aborted) throw taskError;
              const msg = taskError instanceof Error ? taskError.message : String(taskError);
              writer.appendLine(`  [ERROR] ${targetBranch}: ${msg}`);
              results.push({
                taskId: task.id,
                branchName: targetBranch,
                ok: false,
                conflictedFiles: [],
                error: msg,
              });
              writer.finishStep(i, { status: 'failed' });
              recordWaveEvent(deps.repo, {
                waveId: wave.id,
                taskId: task.id,
                category: 'git',
                kind: 'parent_sync_failed',
                actor: 'system',
                title: `父分支同步失败：${targetBranch}`,
                summary: msg,
                commitSha: parentHead,
                logStreamId: writer.streamId,
                createdAt: deps.now(),
              });
            }

            latestSyncSnapshots.set(wave.id, {
              ...initialSnapshot,
              parentHead,
              results: [...results],
            });
          }

          const finishedAt = deps.now();
          const hasFailure = results.some((e) => !e.ok);
          writer.complete(hasFailure ? 'failed' : 'succeeded');
          finalSnapshot = {
            waveId: wave.id,
            streamId: writer.streamId,
            status: hasFailure ? 'failed' : 'succeeded',
            parentBranch: wave.parentBranch,
            parentHead,
            results,
            startedAt,
            finishedAt,
          };
        } catch (error) {
          const finishedAt = deps.now();
          if (writer.signal.aborted) {
            writer.complete('cancelled');
            finalSnapshot = {
              ...initialSnapshot,
              parentHead,
              results,
              status: 'cancelled',
              finishedAt,
            };
          } else {
            const msg = error instanceof Error ? error.message : String(error);
            writer.appendLine(`\n[ERROR] ${msg}`);
            writer.complete('failed', msg);
            finalSnapshot = {
              ...initialSnapshot,
              parentHead,
              results,
              status: 'failed',
              error: msg,
              finishedAt,
            };
          }
        } finally {
          if (worktreeAdded) {
            try {
              const git = await LocalGit.open(repoPath);
              await git.run(['worktree', 'remove', '--force', worktreePath]);
            } catch {
              /* Fallback to rm below. */
            }
          }
          await rm(worktreePath, { recursive: true, force: true }).catch(() => undefined);
          await refreshParentSyncStatus(projectId, wave.id).catch(() => undefined);
          inFlightSyncs.delete(wave.id);
          if (finalSnapshot) {
            latestSyncSnapshots.set(wave.id, finalSnapshot);
          }
          deps.onMutation?.(projectId, wave.id, 'parent_sync_finished');
        }

        if (input.reverifyAfterSync && syncedTaskIds.length > 0 && !writer.signal.aborted) {
          for (const taskId of syncedTaskIds) {
            try {
              deps.startVerifyTask(projectId, wave.id, taskId);
            } catch {
              /* Individual task reverify failure should not crash the sync batch. */
            }
          }
        }
      })
      .finally(() => {
        inFlightSyncs.delete(wave.id);
      });

    void promise.catch(() => undefined);
    inFlightSyncs.set(wave.id, { streamId: writer.streamId, promise });

    const meta = deps.logStreams.getMeta(writer.streamId);
    if (!meta) {
      throw new AppError('LOG_STREAM_NOT_FOUND', '无法读取父分支同步日志流元数据。', 500);
    }

    return {
      waveId: wave.id,
      streamId: writer.streamId,
      alreadyRunning: false,
      stream: meta,
      detail: deps.buildWaveDetail(deps.requireWave(projectId, wave.id)),
    };
  }

  return {
    getCachedParentSyncStatus,
    getLatestParentSyncSnapshot,
    clearWaveSyncState,
    refreshParentSyncStatus,
    startSyncParentToSubBranches,
  };
}
