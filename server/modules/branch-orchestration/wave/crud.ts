/**
 * @file 分支编排波次 CRUD、任务卡片维护、冲突状态同步与 Git Preflight 操作。
 * @implementation 实现波次创建/列表/详情/状态更新/删除、任务 upsert 与状态更新、exclusivePaths 冲突自动标记与解除，以及 preflightWave 远端分支提交状态刷新。
 * @updated 2027-01-02T12:25:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskCard,
  BranchTaskStatus,
  BranchWaveDetail,
  CreateBranchTaskInput,
  CreateWaveRequest,
  GitPreflightResult,
  OrchestrationWave,
  OrchestrationWaveStatus,
  SyncLocalParentBranchResponse,
} from '#shared/branch-orchestration/index.js';
import {
  syncLocalParentFastForward,
  type SyncLocalParentFastForwardResult,
} from '../git/sync-local-parent.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { detectWaveConflicts } from '../git/conflict-radar.js';
import { isValidGitRefName } from '../git/ref.js';
import { inspectRemoteBranchGitState } from '../verification/preview-runner.js';
import { recordSimpleWaveEvent } from './timeline.js';

export interface WaveCrudOpsDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly requireProjectRoot: (projectId: string) => string;
  readonly requireWave: (projectId: string, waveId: string) => OrchestrationWave;
  readonly resolveBaseCommit: (repoPath: string, parentBranch: string) => Promise<string>;
  readonly runPreflight: (options: {
    repoPath: string;
    parentBranch: string;
  }) => Promise<GitPreflightResult>;
  readonly syncLocalParent?: (options: {
    repoPath: string;
    parentBranch: string;
    signal?: AbortSignal;
  }) => Promise<SyncLocalParentFastForwardResult>;
  readonly buildWaveDetail: (wave: OrchestrationWave) => BranchWaveDetail;
  readonly clearWatcherTask: (taskId: string) => void;
  readonly clearWaveSnapshots: (waveId: string) => void;
  readonly clearWaveSyncState: (waveId: string) => void;
  readonly refreshParentSyncStatus: (projectId: string, waveId: string) => Promise<unknown>;
  readonly onMutation?: (projectId: string, waveId: string, reason: string) => void;
  readonly now: () => string;
}

export function createWaveCrudOps(deps: WaveCrudOpsDeps) {
  function reconcileConflictStatuses(waveId: string, timestamp: string): void {
    const tasks = deps.repo.listTasksByWave(waveId);
    const conflicts = detectWaveConflicts(tasks);
    const conflictedIds = new Set<string>();
    for (const conflict of conflicts) {
      conflictedIds.add(conflict.taskAId);
      conflictedIds.add(conflict.taskBId);
    }
    for (const task of tasks) {
      if (conflictedIds.has(task.id) && task.status === 'draft') {
        deps.repo.updateTaskStatus(waveId, task.id, 'conflict_blocked', timestamp);
      } else if (!conflictedIds.has(task.id) && task.status === 'conflict_blocked') {
        deps.repo.updateTaskStatus(waveId, task.id, 'draft', timestamp);
      }
    }
  }

  async function createWave(input: CreateWaveRequest): Promise<BranchWaveDetail> {
    if (!isValidGitRefName(input.parentBranch)) {
      throw new AppError('GIT_INVALID_BRANCH', `无效的父分支名称：${input.parentBranch}`, 400);
    }
    for (const task of input.tasks) {
      if (!isValidGitRefName(task.branchName)) {
        throw new AppError('GIT_INVALID_BRANCH', `无效的任务分支名称：${task.branchName}`, 400);
      }
    }
    const repoPath = deps.requireProjectRoot(input.projectId);
    const baseCommit = await deps.resolveBaseCommit(repoPath, input.parentBranch);
    const timestamp = deps.now();
    const waveId = `wave-${randomUUID()}`;

    const wave: OrchestrationWave = {
      id: waveId,
      projectId: input.projectId,
      title: input.title,
      parentBranch: input.parentBranch,
      baseCommit,
      checkpointCommit: null,
      designDocPath: input.designDocPath ?? null,
      status: 'planning',
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    const initialTasks: BranchTaskCard[] = input.tasks.map((task) => ({
      id: task.id ?? `task-${randomUUID()}`,
      waveId,
      ticketId: task.ticketId ?? null,
      title: task.title,
      branchName: task.branchName,
      baseCommit,
      executor: task.executor,
      status: 'draft',
      exclusivePaths: task.exclusivePaths ?? [],
      sharedAppendPaths: task.sharedAppendPaths ?? [],
      verificationCommands: task.verificationCommands ?? [],
      promptText: task.promptText ?? '',
      dependsOnTaskIds: task.dependsOnTaskIds ?? [],
      localBinding: task.localBinding ?? null,
      cloudBinding: task.cloudBinding ?? null,
      pendingApproval: null,
      gitState: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    }));

    const initialConflicts = detectWaveConflicts(initialTasks);
    const conflictedIds = new Set<string>();
    for (const conflict of initialConflicts) {
      conflictedIds.add(conflict.taskAId);
      conflictedIds.add(conflict.taskBId);
    }

    const preparedTasks = initialTasks.map((task) =>
      conflictedIds.has(task.id) ? { ...task, status: 'conflict_blocked' as const } : task,
    );
    deps.repo.createWaveWithTasks(wave, preparedTasks);
    recordSimpleWaveEvent(
      deps.repo,
      wave.id,
      'git',
      'wave_created',
      'user',
      `创建波次：${wave.title}（${preparedTasks.length} 个任务）`,
      timestamp,
      { summary: `父分支 ${wave.parentBranch} @ ${baseCommit.slice(0, 8)}`, commitSha: baseCommit },
    );
    void deps.refreshParentSyncStatus(wave.projectId, wave.id).catch(() => undefined);

    return deps.buildWaveDetail(wave);
  }

  function listWaves(projectId: string): OrchestrationWave[] {
    deps.requireProjectRoot(projectId);
    return deps.repo.listWavesByProject(projectId);
  }

  function getWaveDetail(projectId: string, waveId: string): BranchWaveDetail {
    const wave = deps.requireWave(projectId, waveId);
    return deps.buildWaveDetail(wave);
  }

  function updateWaveStatus(
    projectId: string,
    waveId: string,
    status: OrchestrationWaveStatus,
    checkpointCommit?: string | null,
  ): BranchWaveDetail {
    deps.requireWave(projectId, waveId);
    deps.repo.updateWaveStatus(projectId, waveId, status, deps.now(), checkpointCommit);
    return getWaveDetail(projectId, waveId);
  }

  function deleteWave(projectId: string, waveId: string): boolean {
    deps.requireWave(projectId, waveId);
    for (const task of deps.repo.listTasksByWave(waveId)) {
      deps.clearWatcherTask(task.id);
    }
    deps.clearWaveSnapshots(waveId);
    deps.clearWaveSyncState(waveId);
    return deps.repo.deleteWave(projectId, waveId);
  }

  function upsertTask(
    projectId: string,
    waveId: string,
    input: CreateBranchTaskInput,
  ): BranchWaveDetail {
    if (!isValidGitRefName(input.branchName)) {
      throw new AppError('GIT_INVALID_BRANCH', `无效的任务分支名称：${input.branchName}`, 400);
    }
    const wave = deps.requireWave(projectId, waveId);
    const timestamp = deps.now();
    const existing = input.id ? deps.repo.getTask(wave.id, input.id) : undefined;
    const task: BranchTaskCard = {
      id: existing?.id ?? input.id ?? `task-${randomUUID()}`,
      waveId: wave.id,
      ticketId: input.ticketId !== undefined ? input.ticketId : (existing?.ticketId ?? null),
      title: input.title,
      branchName: input.branchName,
      baseCommit: existing?.baseCommit ?? wave.baseCommit,
      executor: input.executor,
      status: existing?.status ?? 'draft',
      exclusivePaths: input.exclusivePaths ?? [],
      sharedAppendPaths: input.sharedAppendPaths ?? [],
      verificationCommands: input.verificationCommands ?? [],
      promptText: input.promptText ?? '',
      dependsOnTaskIds: input.dependsOnTaskIds ?? [],
      localBinding:
        input.localBinding !== undefined ? input.localBinding : (existing?.localBinding ?? null),
      cloudBinding:
        input.cloudBinding !== undefined ? input.cloudBinding : (existing?.cloudBinding ?? null),
      pendingApproval: existing?.pendingApproval ?? null,
      gitState: existing?.gitState ?? null,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    deps.repo.upsertTask(task);
    reconcileConflictStatuses(wave.id, timestamp);
    return deps.buildWaveDetail(wave);
  }

  function updateTaskStatus(
    projectId: string,
    waveId: string,
    taskId: string,
    status: BranchTaskStatus,
  ): BranchWaveDetail {
    const wave = deps.requireWave(projectId, waveId);
    const timestamp = deps.now();
    const updated = deps.repo.updateTaskStatus(wave.id, taskId, status, timestamp);
    if (!updated) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `未找到分支任务：${taskId}`, 404);
    }
    reconcileConflictStatuses(wave.id, timestamp);
    deps.onMutation?.(projectId, wave.id, 'status_updated');
    return deps.buildWaveDetail(wave);
  }

  async function preflightWave(projectId: string, waveId: string): Promise<GitPreflightResult> {
    const repoPath = deps.requireProjectRoot(projectId);
    const wave = deps.requireWave(projectId, waveId);
    const result = await deps.runPreflight({ repoPath, parentBranch: wave.parentBranch });
    const tasks = deps.repo.listTasksByWave(wave.id);
    const timestamp = deps.now();
    for (const task of tasks) {
      if (task.status === 'closed') continue;
      const targetBranch = (task.cloudBinding?.remoteBranchName ?? task.branchName).trim();
      const inspected = await inspectRemoteBranchGitState({
        repoPath,
        remoteName: result.remoteRef.split('/')[0] || 'origin',
        branchName: targetBranch,
        baseCommit: task.baseCommit,
        parentBranch: wave.parentBranch,
        fetchRemote: true,
      });
      deps.repo.upsertTask({
        ...task,
        gitState: {
          remoteBranchExists: inspected.remoteBranchExists,
          ...(inspected.latestCommit ? { latestCommit: inspected.latestCommit } : {}),
          aheadOfParent: inspected.aheadOfParent,
          behindParent: inspected.behindParent,
          ...(task.gitState?.outOfScopeFiles
            ? { outOfScopeFiles: task.gitState.outOfScopeFiles }
            : {}),
          lastFetchedAt: timestamp,
        },
        updatedAt: timestamp,
      });
    }
    return result;
  }

  async function syncLocalParentBranch(
    projectId: string,
    waveId: string,
    signal?: AbortSignal,
  ): Promise<SyncLocalParentBranchResponse> {
    const repoPath = deps.requireProjectRoot(projectId);
    const wave = deps.requireWave(projectId, waveId);
    const runSync = deps.syncLocalParent ?? syncLocalParentFastForward;
    const synced = await runSync({ repoPath, parentBranch: wave.parentBranch, signal });
    const timestamp = deps.now();

    let updatedWaveBaseCommit = false;
    if (wave.baseCommit !== synced.newHead) {
      updatedWaveBaseCommit = deps.repo.updateWaveBaseCommit(
        projectId,
        wave.id,
        synced.newHead,
        timestamp,
      );
    }

    const updatedDraftTaskIds: string[] = [];
    const tasks = deps.repo.listTasksByWave(wave.id);
    for (const task of tasks) {
      const isUnlaunchedDraft =
        (task.status === 'draft' || task.status === 'conflict_blocked') &&
        !task.gitState?.remoteBranchExists &&
        !task.cloudBinding?.tabId &&
        !task.localBinding?.worktreePath;
      if (isUnlaunchedDraft && task.baseCommit !== synced.newHead) {
        deps.repo.upsertTask({
          ...task,
          baseCommit: synced.newHead,
          updatedAt: timestamp,
        });
        updatedDraftTaskIds.push(task.id);
      }
    }

    recordSimpleWaveEvent(
      deps.repo,
      wave.id,
      'git',
      'local_parent_synced',
      'user',
      `快进同步本地父分支 ${wave.parentBranch}（${synced.previousHead.slice(0, 8)} → ${synced.newHead.slice(0, 8)}）`,
      timestamp,
      {
        summary:
          updatedDraftTaskIds.length > 0
            ? `同步策略：${synced.strategy}；已刷新波次及 ${updatedDraftTaskIds.length} 个草稿任务基线。`
            : `同步策略：${synced.strategy}。`,
        commitSha: synced.newHead,
      },
    );

    deps.onMutation?.(projectId, wave.id, 'local_parent_synced');
    const refreshedWave = deps.requireWave(projectId, waveId);
    await deps.refreshParentSyncStatus?.(projectId, wave.id).catch(() => undefined);
    const detail = deps.buildWaveDetail(refreshedWave);

    return {
      waveId: wave.id,
      parentBranch: wave.parentBranch,
      previousHead: synced.previousHead,
      newHead: synced.newHead,
      strategy: synced.strategy,
      updatedWaveBaseCommit,
      updatedDraftTaskIds,
      preflight: synced.preflight,
      detail,
    };
  }

  return {
    reconcileConflictStatuses,
    createWave,
    listWaves,
    getWaveDetail,
    updateWaveStatus,
    deleteWave,
    upsertTask,
    updateTaskStatus,
    preflightWave,
    syncLocalParentBranch,
  };
}
