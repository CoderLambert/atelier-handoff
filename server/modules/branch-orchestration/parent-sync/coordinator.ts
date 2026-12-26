/**
 * @file 实现父分支最新提交向活跃子分支的一键流式同步协调器。
 * @implementation 维护波次级同步状态缓存与在途同步去重映射，依托 git-ops 与 status 在隔离临时 worktree 中逐分支执行 --no-ff 合并与非强推远端，实时写入日志流并支持同步后可选自动复验。
 * @updated 2026-12-26T15:30:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import type {
  BranchWaveDetail,
  OrchestrationWave,
  ParentSyncBranchResult,
  ParentSyncStatus,
  StartSyncParentRequest,
  StartSyncParentResponse,
  WaveParentSyncSnapshot,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { LocalGit } from '#server/modules/git/index.js';
import type { LogStreamService } from '#server/modules/log-streams/index.js';
import { isValidGitRefName } from '../git/ref.js';
import { assertIsolatedWorktreeRoot } from '../verification/isolated-exec.js';
import { assertSyncCommitConfigReady, syncSingleTaskBranch } from './git-ops.js';
import { computeParentSyncStatus } from './status.js';

export { computeParentSyncStatus } from './status.js';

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
          await assertSyncCommitConfigReady(git, writer.signal);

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

            const outcome = await syncSingleTaskBranch({
              git,
              wtGit,
              repo: deps.repo,
              writer,
              repoPath,
              worktreePath,
              wave,
              task,
              stepIndex: i,
              totalSteps: targets.length,
              parentHead,
              remoteName,
              pushRemote: input.pushRemote,
              now: deps.now,
            });
            results.push(outcome.entry);
            if (outcome.synced) syncedTaskIds.push(task.id);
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
          if (finalSnapshot) latestSyncSnapshots.set(wave.id, finalSnapshot);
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
      .finally(() => inFlightSyncs.delete(wave.id));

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
