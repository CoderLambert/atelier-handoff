/**
 * @file 分支编排波次的父分支合并与 Checkpoint 回滚编排操作。
 * @implementation 封装 mergeWave（重操作加锁、Checkpoint 持久化、异常回退与父分支同步刷新）及 rollbackWaveMerge（revert/reset 回滚与任务状态恢复）。
 * @updated 2027-01-02T03:23:51+08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  BranchWaveDetail,
  MergeWaveRequest,
  MergeWaveResponse,
  OrchestrationWave,
  RollbackWaveMergeRequest,
  RollbackWaveMergeResponse,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { mergeGithubMain } from './github-main.js';
import { mergeWaveToParent } from './execute.js';
import { rollbackWaveMerge as runRollbackWaveMerge } from './rollback.js';
import { recordSimpleWaveEvent } from '../wave/timeline.js';

export interface WaveMergeOpsDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly requireProjectRoot: (projectId: string) => string;
  readonly requireWorktreeRoot: () => string;
  readonly requireWave: (projectId: string, waveId: string) => OrchestrationWave;
  readonly buildWaveDetail: (wave: OrchestrationWave) => BranchWaveDetail;
  readonly withHeavyOp: <T>(projectId: string, fn: () => Promise<T>) => Promise<T>;
  readonly refreshParentSyncStatus: (projectId: string, waveId: string) => Promise<unknown>;
  readonly now: () => string;
}

export function createWaveMergeOps(deps: WaveMergeOpsDeps) {
  async function mergeWave(
    projectId: string,
    waveId: string,
    input: MergeWaveRequest = {},
    signal?: AbortSignal,
  ): Promise<MergeWaveResponse> {
    const repoPath = deps.requireProjectRoot(projectId);
    const worktreeRoot = deps.requireWorktreeRoot();
    const wave = deps.requireWave(projectId, waveId);
    return deps.withHeavyOp(projectId, async () => {
      if (input.target === 'github-main') {
        if (input.taskIds || input.allowNonVerified !== undefined || input.remoteName)
          throw new AppError('BRANCH_MAIN_SCOPE', '仅允许整波验收后合入 origin/main。');
        return mergeGithubMain(
          {
            repo: deps.repo,
            now: deps.now,
            detail: () => deps.buildWaveDetail(deps.requireWave(projectId, waveId)),
          },
          projectId,
          waveId,
          repoPath,
          signal,
        );
      }
      const allTasks = deps.repo.listTasksByWave(wave.id);
      const requestedIds = input.taskIds ? new Set(input.taskIds) : null;
      const targets = allTasks.filter((task) => {
        if (task.status === 'closed' || task.status === 'merged') return false;
        if (requestedIds !== null) {
          return (
            requestedIds.has(task.id) && (input.allowNonVerified || task.status === 'verified')
          );
        }
        return task.status === 'verified';
      });

      if (targets.length === 0) {
        throw new AppError(
          'BRANCH_NO_VERIFIED_TASKS',
          '没有已通过单分支验证的可合并任务；请先完成单分支验收。',
          409,
        );
      }

      const previousCheckpoint = wave.checkpointCommit ?? null;
      deps.repo.updateWaveStatus(projectId, wave.id, 'verifying', deps.now());

      try {
        const merged = await mergeWaveToParent({
          repoPath,
          worktreeRoot,
          parentBranch: wave.parentBranch,
          remoteName: input.remoteName,
          targets: targets.map((task) => ({
            taskId: task.id,
            branchName: task.branchName,
            remoteBranchName: task.cloudBinding?.remoteBranchName,
          })),
          onCheckpointRecorded: (checkpointCommit) => {
            deps.repo.updateWaveStatus(
              projectId,
              wave.id,
              'verifying',
              deps.now(),
              checkpointCommit,
            );
          },
          signal,
        });

        const timestamp = deps.now();
        for (const taskId of merged.mergedTaskIds) {
          deps.repo.updateTaskStatus(wave.id, taskId, 'merged', timestamp);
        }

        const remainingActive = deps.repo
          .listTasksByWave(wave.id)
          .filter((t) => t.status !== 'closed' && t.status !== 'merged');
        deps.repo.updateWaveStatus(
          projectId,
          wave.id,
          remainingActive.length === 0 ? 'merged' : 'active',
          timestamp,
          merged.checkpointCommit,
        );

        recordSimpleWaveEvent(
          deps.repo,
          wave.id,
          'git',
          'wave_merged',
          'user',
          `已合并 ${merged.mergedTaskIds.length} 个分支入 ${wave.parentBranch}`,
          timestamp,
          {
            summary: `Checkpoint ${merged.checkpointCommit.slice(0, 8)} → HEAD ${merged.headCommit.slice(0, 8)}`,
            commitSha: merged.headCommit,
          },
        );
        await deps.refreshParentSyncStatus(projectId, wave.id).catch(() => undefined);
        return {
          ...merged,
          detail: deps.buildWaveDetail(deps.requireWave(projectId, wave.id)),
        };
      } catch (error) {
        const recoveryFailed =
          error instanceof AppError && error.code === 'GIT_PARTIAL_MERGE_RECOVERY_FAILED';
        deps.repo.updateWaveStatus(
          projectId,
          wave.id,
          'active',
          deps.now(),
          recoveryFailed ? undefined : previousCheckpoint,
        );
        throw error;
      }
    });
  }

  async function rollbackWaveMerge(
    projectId: string,
    waveId: string,
    input: RollbackWaveMergeRequest = {},
  ): Promise<RollbackWaveMergeResponse> {
    const repoPath = deps.requireProjectRoot(projectId);
    const wave = deps.requireWave(projectId, waveId);
    if (!wave.checkpointCommit) {
      throw new AppError('BRANCH_NO_CHECKPOINT', '当前波次尚未记录合并前 Checkpoint 提交。', 409);
    }

    const result = await runRollbackWaveMerge({
      repoPath,
      parentBranch: wave.parentBranch,
      remoteName: input.remoteName,
      checkpointCommit: wave.checkpointCommit,
      strategy: input.strategy,
      confirmReset: input.confirmReset,
    });

    const timestamp = deps.now();
    for (const task of deps.repo.listTasksByWave(wave.id)) {
      if (task.status === 'merged') {
        deps.repo.updateTaskStatus(wave.id, task.id, 'verified', timestamp);
      }
    }
    deps.repo.updateWaveStatus(projectId, wave.id, 'active', timestamp, null);
    recordSimpleWaveEvent(
      deps.repo,
      wave.id,
      'git',
      'wave_rolled_back',
      'user',
      `已回滚波次合并（${result.strategy}）`,
      timestamp,
      {
        summary: `${result.previousHead.slice(0, 8)} → ${result.currentHead.slice(0, 8)}`,
        commitSha: result.currentHead,
      },
    );
    await deps.refreshParentSyncStatus(projectId, wave.id).catch(() => undefined);
    return {
      ...result,
      detail: deps.buildWaveDetail(deps.requireWave(projectId, wave.id)),
    };
  }

  return {
    mergeWave,
    rollbackWaveMerge,
  };
}
