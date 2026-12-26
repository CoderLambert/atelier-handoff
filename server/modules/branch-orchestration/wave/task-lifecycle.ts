/**
 * @file 封装分支任务卡关闭、重开、已合并任务批量清理与云端会话绑定同步逻辑。
 * @implementation 从 service.ts 拆出独立任务生命周期子模块，保持核心编排服务精简，同时在关闭/重开边沿记录波次时间线事件。
 * @updated 2026-12-26T16:10:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  BranchWaveDetail,
  CleanupMergedTasksResponse,
  CloseBranchTaskResponse,
  OrchestrationWave,
  SyncCloudSessionRequest,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { recordSimpleWaveEvent } from './timeline.js';

export interface TaskLifecycleDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly requireWave: (projectId: string, waveId: string) => OrchestrationWave;
  readonly buildWaveDetail: (wave: OrchestrationWave) => BranchWaveDetail;
  readonly reconcileConflictStatuses: (waveId: string, timestamp: string) => void;
  readonly clearWatcherTask: (taskId: string) => void;
  readonly onMutation?: (projectId: string, waveId: string, reason: string) => void;
  readonly now: () => string;
}

export function createTaskLifecycleOps(deps: TaskLifecycleDeps) {
  function closeTask(projectId: string, waveId: string, taskId: string): CloseBranchTaskResponse {
    const wave = deps.requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `找不到分支任务：${taskId}`, 404);
    }
    deps.clearWatcherTask(task.id);
    const closedTabId = task.cloudBinding?.tabId ?? null;
    const nextCloudBinding = task.cloudBinding
      ? (() => {
          const { tabId: _removedTabId, ...rest } = task.cloudBinding;
          return rest;
        })()
      : undefined;

    const timestamp = deps.now();
    deps.repo.upsertTask({
      ...task,
      status: 'closed',
      ...(nextCloudBinding !== undefined ? { cloudBinding: nextCloudBinding } : {}),
      pendingApproval: null,
      updatedAt: timestamp,
    });
    deps.reconcileConflictStatuses(wave.id, timestamp);
    recordSimpleWaveEvent(
      deps.repo,
      wave.id,
      'execution',
      'task_closed',
      'user',
      `关闭分支任务：${task.branchName}`,
      timestamp,
      { taskId: task.id },
    );
    deps.onMutation?.(projectId, wave.id, 'task_closed');

    return {
      taskId: task.id,
      status: 'closed',
      closedTabId,
      detail: deps.buildWaveDetail(deps.requireWave(projectId, wave.id)),
    };
  }

  function reopenTask(projectId: string, waveId: string, taskId: string): BranchWaveDetail {
    const wave = deps.requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `找不到分支任务：${taskId}`, 404);
    }
    if (task.status !== 'closed') {
      throw new AppError('BRANCH_TASK_NOT_CLOSED', '仅已关闭的任务支持重新打开。', 409);
    }
    const timestamp = deps.now();
    deps.clearWatcherTask(task.id);
    deps.repo.upsertTask({
      ...task,
      status: 'draft',
      pendingApproval: null,
      updatedAt: timestamp,
    });
    deps.reconcileConflictStatuses(wave.id, timestamp);
    recordSimpleWaveEvent(
      deps.repo,
      wave.id,
      'execution',
      'task_reopened',
      'user',
      `重新打开分支任务：${task.branchName}`,
      timestamp,
      { taskId: task.id },
    );
    deps.onMutation?.(projectId, wave.id, 'task_reopened');
    return deps.buildWaveDetail(deps.requireWave(projectId, wave.id));
  }

  function cleanupMergedTasks(projectId: string, waveId: string): CleanupMergedTasksResponse {
    const wave = deps.requireWave(projectId, waveId);
    const tasks = deps.repo.listTasksByWave(wave.id);
    const cleanedTaskIds: string[] = [];
    const closedTabIds: string[] = [];
    const timestamp = deps.now();

    for (const task of tasks) {
      if (task.status !== 'merged') continue;
      deps.clearWatcherTask(task.id);
      cleanedTaskIds.push(task.id);
      if (task.cloudBinding?.tabId) {
        closedTabIds.push(task.cloudBinding.tabId);
      }
      const nextCloudBinding = task.cloudBinding
        ? (() => {
            const { tabId: _removedTabId, ...rest } = task.cloudBinding;
            return rest;
          })()
        : undefined;
      deps.repo.upsertTask({
        ...task,
        status: 'closed',
        ...(nextCloudBinding !== undefined ? { cloudBinding: nextCloudBinding } : {}),
        pendingApproval: null,
        updatedAt: timestamp,
      });
    }

    if (cleanedTaskIds.length > 0) {
      deps.onMutation?.(projectId, wave.id, 'merged_tasks_cleaned');
    }
    return {
      cleanedTaskIds,
      closedTabIds,
      detail: deps.buildWaveDetail(deps.requireWave(projectId, wave.id)),
    };
  }

  function syncTaskCloudSession(
    projectId: string,
    waveId: string,
    taskId: string,
    input: SyncCloudSessionRequest,
  ): BranchWaveDetail {
    const wave = deps.requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `未找到分支任务：${taskId}`, 404);
    }
    if (!task.cloudBinding) {
      return deps.buildWaveDetail(wave);
    }
    const nextTabId = input.tabId ?? task.cloudBinding.tabId;
    const nextSessionUrl = task.cloudBinding.sessionUrl ?? input.sessionUrl;
    if (nextTabId === task.cloudBinding.tabId && nextSessionUrl === task.cloudBinding.sessionUrl) {
      return deps.buildWaveDetail(wave);
    }
    const timestamp = deps.now();
    deps.repo.upsertTask({
      ...task,
      cloudBinding: {
        ...task.cloudBinding,
        ...(nextTabId ? { tabId: nextTabId } : {}),
        ...(nextSessionUrl ? { sessionUrl: nextSessionUrl } : {}),
      },
      updatedAt: timestamp,
    });
    return deps.buildWaveDetail(deps.requireWave(projectId, wave.id));
  }

  return {
    closeTask,
    reopenTask,
    cleanupMergedTasks,
    syncTaskCloudSession,
  };
}
