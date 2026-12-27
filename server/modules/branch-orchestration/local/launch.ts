/**
 * @file 并行分支编排本地 worktree 任务批量启动协调器。
 * @implementation 复用 exclusivePaths 冲突雷达与 inFlightLaunch 互斥锁，为波次中的 local-worktree 任务批量分配隔离工作树、持久化 localBinding、更新状态并写入波次时间线。
 * @updated 2026-12-26T18:10:00-08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskStatus,
  LaunchLocalTaskResultItem,
  LaunchWaveLocalTasksRequest,
  LaunchWaveLocalTasksResponse,
} from '#shared/branch-orchestration/index.js';
import { detectWaveConflicts } from '../git/conflict-radar.js';
import { recordSimpleWaveEvent } from '../wave/timeline.js';
import { createLocalWorktreeExecutor } from './executor.js';
import type { LocalLaunchOpsDeps } from './types.js';

const LAUNCHABLE_LOCAL_TASK_STATUSES: ReadonlySet<BranchTaskStatus> = new Set([
  'draft',
  'conflict_blocked',
  'failed',
]);

export function createLocalLaunchOps(deps: LocalLaunchOpsDeps) {
  const executor = deps.executor ?? createLocalWorktreeExecutor();

  async function launchLocalTasks(
    projectId: string,
    waveId: string,
    input: LaunchWaveLocalTasksRequest = { createBranchIfMissing: true, linkNodeModules: true },
    signal?: AbortSignal,
  ): Promise<LaunchWaveLocalTasksResponse> {
    const repoPath = deps.requireProjectRoot(projectId);
    const worktreeRoot = deps.requireWorktreeRoot();
    const wave = deps.requireWave(projectId, waveId);

    const allTasks = deps.repo.listTasksByWave(wave.id);
    const requestedIds = input.taskIds ? new Set(input.taskIds) : null;
    const targets = allTasks.filter((task) => {
      if (task.executor !== 'local-worktree') return false;
      if (task.status === 'closed' || task.status === 'merged') return false;
      if (requestedIds !== null) return requestedIds.has(task.id);
      return LAUNCHABLE_LOCAL_TASK_STATUSES.has(task.status);
    });

    if (targets.length === 0) {
      throw new AppError(
        'BRANCH_NO_LOCAL_TASKS',
        '当前波次没有可启动的本地 worktree 分支任务。',
        400,
      );
    }

    const conflicts = detectWaveConflicts(allTasks);
    const targetIds = new Set(targets.map((task) => task.id));
    const blockingConflicts = conflicts.filter(
      (conflict) => targetIds.has(conflict.taskAId) || targetIds.has(conflict.taskBId),
    );
    if (blockingConflicts.length > 0) {
      throw new AppError(
        'BRANCH_PATH_CONFLICT',
        `检测到 ${blockingConflicts.length} 处 exclusivePaths 路径冲突，请先调整路径边界、建立串行依赖或关闭冲突任务后再启动。`,
        409,
      );
    }

    const lockedTaskIds: string[] = [];
    for (const task of targets) {
      if (deps.inFlightLaunch.has(task.id)) {
        for (const id of lockedTaskIds) deps.inFlightLaunch.delete(id);
        throw new AppError(
          'BRANCH_LAUNCH_IN_FLIGHT',
          `分支任务 ${task.branchName} 正在启动中，请勿重复并发派发。`,
          409,
        );
      }
      deps.inFlightLaunch.add(task.id);
      lockedTaskIds.push(task.id);
    }

    const results: LaunchLocalTaskResultItem[] = [];
    try {
      for (const task of targets) {
        signal?.throwIfAborted();
        const timestamp = deps.now();
        try {
          const provisioned = await executor.provisionWorktree({
            repoPath,
            worktreeRoot,
            waveId: wave.id,
            taskId: task.id,
            branchName: task.branchName,
            baseRef: input.baseRef ?? task.baseCommit ?? wave.baseCommit,
            createBranchIfMissing: input.createBranchIfMissing ?? true,
            linkNodeModules: input.linkNodeModules ?? true,
            signal,
          });
          deps.repo.upsertTask({
            ...task,
            status: 'running',
            localBinding: {
              worktreeId: provisioned.worktreeId,
              worktreePath: provisioned.worktreePath,
              sessionId: task.localBinding?.sessionId,
            },
            updatedAt: timestamp,
          });
          recordSimpleWaveEvent(
            deps.repo,
            wave.id,
            'execution',
            provisioned.status === 'reused' ? 'local_worktree_reused' : 'local_worktree_launched',
            'system',
            provisioned.status === 'reused'
              ? `复用本地 worktree：${task.branchName}`
              : `已启动本地 worktree：${task.branchName}`,
            timestamp,
            {
              taskId: task.id,
              summary: provisioned.worktreePath,
              commitSha: provisioned.baseCommit,
            },
          );
          results.push({
            taskId: task.id,
            branchName: task.branchName,
            status: provisioned.status,
            worktreeId: provisioned.worktreeId,
            worktreePath: provisioned.worktreePath,
            baseCommit: provisioned.baseCommit,
          });
        } catch (error) {
          if (signal?.aborted) {
            throw error;
          }
          const message = error instanceof Error ? error.message : String(error);
          deps.repo.upsertTask({
            ...task,
            status: 'failed',
            updatedAt: timestamp,
          });
          results.push({
            taskId: task.id,
            branchName: task.branchName,
            status: 'failed',
            error: message,
          });
        }
      }

      let finalized = false;
      const finalizeWave = () => {
        if (finalized || results.length === 0) return;
        finalized = true;
        if (wave.status === 'planning' && results.some((item) => item.status !== 'failed')) {
          deps.repo.updateWaveStatus(projectId, wave.id, 'active', deps.now());
        }
        deps.onMutation?.(projectId, wave.id, 'local_tasks_launched');
      };
      finalizeWave();
      const updatedWave = deps.requireWave(projectId, wave.id);
      return {
        results,
        detail: deps.buildWaveDetail(updatedWave),
      };
    } finally {
      if (results.length > 0) {
        const currentWave = deps.repo.getWave(projectId, wave.id);
        if (
          currentWave?.status === 'planning' &&
          results.some((item) => item.status !== 'failed')
        ) {
          deps.repo.updateWaveStatus(projectId, wave.id, 'active', deps.now());
          deps.onMutation?.(projectId, wave.id, 'local_tasks_launched');
        }
      }
      for (const id of lockedTaskIds) {
        deps.inFlightLaunch.delete(id);
      }
    }
  }

  return { launchLocalTasks };
}
