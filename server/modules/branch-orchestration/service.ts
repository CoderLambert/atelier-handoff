/**
 * @file 并行分支编排工作台核心业务服务薄装配层。
 * @implementation 聚合波次 CRUD、云端发射与巡检、云端追问/审批/增量文档、隔离验证、父分支同步、合并/回滚、任务生命周期与时间线协调器，对外保持 createBranchOrchestrationService 导出签名与行为 100% 兼容。
 * @updated 2027-01-02T12:25:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  BranchWaveDetail,
  CreateWaveTimelineNoteRequest,
  CreateWaveTimelineNoteResponse,
  DryRunMergeWaveRequest,
  DryRunMergeWaveResponse,
  ListWaveTimelineResponse,
  OpenCoordinatorSessionRequest,
  OpenCoordinatorSessionResponse,
  OrchestrationWave,
  StartDryRunMergeWaveResponse,
  StartSyncParentRequest,
  StartSyncParentResponse,
  StartVerifyBranchTaskResponse,
  VerifyBranchTaskRequest,
  VerifyBranchTaskResponse,
} from '#shared/branch-orchestration/index.js';
import { createDesktopBrowserSessionDriver } from '#server/modules/cloud-sessions/index.js';
import { createCloudFollowUpOps } from './cloud/follow-up.js';
import { createCloudLaunchOps } from './cloud/launch.js';
import { createCloudPollingOps } from './cloud/polling.js';
import { createDesignDocDeltaOps } from './design-doc/delta.js';
import { createDesignDocWatcher } from './design-doc/watcher.js';
import { createLocalLaunchOps } from './local/launch.js';
import { createCloudSessionWatcher } from './cloud/watcher.js';
import { detectWaveConflicts } from './git/conflict-radar.js';
import { openWaveCoordinatorSession } from './wave/coordinator-session.js';
import { runCloudGitPreflight } from './git/preflight.js';
import { createWaveParentSyncCoordinator } from './parent-sync/coordinator.js';
import {
  defaultResolveBaseCommit,
  type BranchOrchestrationServiceDeps,
  type PollCloudTasksInternalOptions,
} from './service-types.js';
import { createTaskLifecycleOps } from './wave/task-lifecycle.js';
import { addWaveTimelineNoteEvent, listWaveTimelineEvents } from './wave/timeline.js';
import { createWaveVerificationCoordinator } from './verification/coordinator.js';
import { createWaveCrudOps } from './wave/crud.js';
import { createWaveMergeOps } from './merge/wave-ops.js';

export type { BranchOrchestrationServiceDeps, PollCloudTasksInternalOptions };

export function createBranchOrchestrationService(deps: BranchOrchestrationServiceDeps) {
  const resolveBaseCommit = deps.resolveBaseCommit ?? defaultResolveBaseCommit;
  const runPreflight =
    deps.runPreflight ??
    ((options: { repoPath: string; parentBranch: string }) => runCloudGitPreflight(options));
  const nowMs = deps.nowMs ?? (() => Date.now());
  const now = deps.now ?? (() => new Date(nowMs()).toISOString());
  const inFlightLaunch = new Set<string>();
  const hooks = deps.hooks;

  function withHeavyOp<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
    hooks?.onHeavyOpStart?.(projectId);
    return fn().finally(() => {
      hooks?.onHeavyOpEnd?.(projectId);
    });
  }

  const watcher = createCloudSessionWatcher({ nowMs });
  const createDriver =
    deps.createDriver ??
    ((opts: { projectId: string; runId: string; allowedOrigins?: readonly string[] }) =>
      createDesktopBrowserSessionDriver(opts));

  function requireProjectRoot(projectId: string): string {
    const root = deps.resolveProjectRoot(projectId);
    if (!root) {
      throw new AppError('PROJECT_NOT_FOUND', `未找到项目：${projectId}`, 404);
    }
    return root;
  }

  function requireWave(projectId: string, waveId: string): OrchestrationWave {
    const wave = deps.repo.getWave(projectId, waveId);
    if (!wave) {
      throw new AppError('BRANCH_WAVE_NOT_FOUND', `未找到分支编排波次：${waveId}`, 404);
    }
    return wave;
  }

  function requireWorktreeRoot(): string {
    const root = deps.resolveWorktreeRoot?.();
    if (!root) {
      throw new AppError(
        'WORKTREE_ROOT_UNAVAILABLE',
        '当前未配置托管 worktree 根目录，无法执行隔离验证或预合并。',
        500,
      );
    }
    return root;
  }

  function buildWaveDetail(wave: OrchestrationWave): BranchWaveDetail {
    const tasks = deps.repo.listTasksByWave(wave.id);
    const conflicts = detectWaveConflicts(tasks);
    const taskVerifications = verificationCoordinator.getTaskVerificationsForWave(wave.id);
    const latestDryRun = verificationCoordinator.getWaveDryRunSnapshot(wave.id);
    const parentSyncStatus = parentSyncCoordinator.getCachedParentSyncStatus(wave.id);
    const latestParentSync = parentSyncCoordinator.getLatestParentSyncSnapshot(wave.id);
    return {
      wave,
      tasks,
      conflicts,
      ...(Object.keys(taskVerifications).length > 0 ? { taskVerifications } : {}),
      ...(latestDryRun ? { latestDryRun } : {}),
      ...(parentSyncStatus ? { parentSyncStatus } : {}),
      ...(latestParentSync ? { latestParentSync } : {}),
    };
  }

  const verificationCoordinator = createWaveVerificationCoordinator({
    repo: deps.repo,
    logStreams: deps.logStreams,
    requireProjectRoot,
    requireWorktreeRoot,
    requireWave,
    buildWaveDetail,
    sendTaskFollowUp: (pId, wId, tId, payload, sig) =>
      cloudFollowUpOps.sendTaskFollowUp(pId, wId, tId, payload, sig),
    withHeavyOp,
    onMutation: hooks?.onMutation,
    now,
  });

  const parentSyncCoordinator = createWaveParentSyncCoordinator({
    repo: deps.repo,
    logStreams: verificationCoordinator.logStreams,
    requireProjectRoot,
    requireWorktreeRoot,
    requireWave,
    buildWaveDetail,
    startVerifyTask: (pId, wId, tId) => verificationCoordinator.startVerifyTask(pId, wId, tId),
    withHeavyOp,
    onMutation: hooks?.onMutation,
    now,
  });

  const waveCrudOps = createWaveCrudOps({
    repo: deps.repo,
    requireProjectRoot,
    requireWave,
    resolveBaseCommit,
    runPreflight,
    syncLocalParent: deps.syncLocalParent,
    buildWaveDetail,
    clearWatcherTask: (taskId) => watcher.clearTask(taskId),
    clearWaveSnapshots: (waveId) => verificationCoordinator.clearWaveSnapshots(waveId),
    clearWaveSyncState: (waveId) => {
      parentSyncCoordinator.clearWaveSyncState(waveId);
      designDocWatcher.unwatchWave(waveId);
      designDocWatchProjects.delete(waveId);
    },
    refreshParentSyncStatus: (projectId, waveId) =>
      parentSyncCoordinator.refreshParentSyncStatus(projectId, waveId),
    onMutation: hooks?.onMutation,
    now,
  });

  const waveMergeOps = createWaveMergeOps({
    repo: deps.repo,
    requireProjectRoot,
    requireWorktreeRoot,
    requireWave,
    buildWaveDetail,
    withHeavyOp,
    refreshParentSyncStatus: (projectId, waveId) =>
      parentSyncCoordinator.refreshParentSyncStatus(projectId, waveId),
    now,
  });

  const localLaunchOps = createLocalLaunchOps({
    repo: deps.repo,
    inFlightLaunch,
    requireProjectRoot,
    requireWorktreeRoot,
    requireWave,
    buildWaveDetail,
    executor: deps.localWorktreeExecutor,
    onMutation: hooks?.onMutation,
    now,
  });

  const designDocWatchProjects = new Map<string, string>();
  const designDocWatcher = createDesignDocWatcher({
    debounceMs: deps.designDocWatchDebounceMs,
    now,
    onDriftDetected: (event) => {
      const projectId = designDocWatchProjects.get(event.waveId);
      if (projectId) {
        hooks?.onDesignDocDrift?.(projectId, event);
        hooks?.onMutation?.(projectId, event.waveId, 'design_doc_drift_detected');
      }
    },
    onError: (waveId, error) => {
      const projectId = designDocWatchProjects.get(waveId);
      if (hooks?.onDesignDocWatchError) {
        hooks.onDesignDocWatchError(projectId, waveId, error);
        return;
      }
      console.error(`[branch-orchestration] design doc watcher error (wave=${waveId}):`, error);
    },
  });

  const cloudLaunchOps = createCloudLaunchOps({
    repo: deps.repo,
    inFlightLaunch,
    requireProjectRoot,
    requireWave,
    buildWaveDetail,
    runPreflight,
    launchCloudBatch: deps.launchCloudBatch,
    createDriver,
    onMutation: hooks?.onMutation,
    now,
  });

  const cloudPollingOps = createCloudPollingOps({
    repo: deps.repo,
    watcher,
    resolveProjectRoot: deps.resolveProjectRoot,
    requireWave,
    buildWaveDetail,
    createDriver,
    now,
  });

  const cloudFollowUpOps = createCloudFollowUpOps({
    repo: deps.repo,
    watcher,
    inFlightLaunch,
    requireWave,
    buildWaveDetail,
    getTaskSnapshot: (wId, tId) => verificationCoordinator.getTaskSnapshot(wId, tId),
    createDriver,
    onMutation: hooks?.onMutation,
    now,
  });

  const designDocDeltaOps = createDesignDocDeltaOps({
    repo: deps.repo,
    watcher,
    inFlightLaunch,
    requireProjectRoot,
    requireWave,
    buildWaveDetail,
    createDriver,
    sendTaskFollowUp: cloudFollowUpOps.sendTaskFollowUp,
    onMutation: hooks?.onMutation,
    now,
  });

  const { closeTask, reopenTask, cleanupMergedTasks, syncTaskCloudSession } =
    createTaskLifecycleOps({
      repo: deps.repo,
      requireWave,
      buildWaveDetail,
      reconcileConflictStatuses: waveCrudOps.reconcileConflictStatuses,
      clearWatcherTask: (taskId) => watcher.clearTask(taskId),
      onMutation: hooks?.onMutation,
      now,
    });

  const verifyTask = (
    projectId: string,
    waveId: string,
    taskId: string,
    input: VerifyBranchTaskRequest = {},
    signal?: AbortSignal,
  ): Promise<VerifyBranchTaskResponse> =>
    verificationCoordinator.verifyTask(projectId, waveId, taskId, input, signal);

  const startVerifyTask = (
    projectId: string,
    waveId: string,
    taskId: string,
    input: VerifyBranchTaskRequest = {},
  ): StartVerifyBranchTaskResponse =>
    verificationCoordinator.startVerifyTask(projectId, waveId, taskId, input);

  const dryRunMergeWave = (
    projectId: string,
    waveId: string,
    input: DryRunMergeWaveRequest = {},
    signal?: AbortSignal,
  ): Promise<DryRunMergeWaveResponse> =>
    verificationCoordinator.dryRunMergeWave(projectId, waveId, input, signal);

  const startDryRunMergeWave = (
    projectId: string,
    waveId: string,
    input: DryRunMergeWaveRequest = {},
  ): StartDryRunMergeWaveResponse =>
    verificationCoordinator.startDryRunMergeWave(projectId, waveId, input);

  const listWaveTimeline = (
    projectId: string,
    waveId: string,
    options?: Parameters<typeof listWaveTimelineEvents>[2],
  ): ListWaveTimelineResponse =>
    listWaveTimelineEvents(deps.repo, requireWave(projectId, waveId).id, options);

  const addWaveTimelineNote = (
    projectId: string,
    waveId: string,
    input: CreateWaveTimelineNoteRequest,
  ): CreateWaveTimelineNoteResponse => {
    const wave = requireWave(projectId, waveId);
    const res = addWaveTimelineNoteEvent(deps.repo, wave.id, input, now());
    hooks?.onMutation?.(projectId, wave.id, 'timeline_note_added');
    return res;
  };

  const openCoordinatorSession = (
    projectId: string,
    waveId: string,
    input: OpenCoordinatorSessionRequest = {},
  ): Promise<OpenCoordinatorSessionResponse> =>
    openWaveCoordinatorSession(
      {
        repo: deps.repo,
        logStreams: verificationCoordinator.logStreams,
        sessionAdapter: deps.coordinatorSessionAdapter,
        requireProjectRoot,
        requireWave,
        getTaskSnapshot: (wId, tId) => verificationCoordinator.getTaskSnapshot(wId, tId),
        buildWaveDetail,
        onMutation: hooks?.onMutation,
        now,
      },
      projectId,
      waveId,
      input,
    );

  const startSyncParentToSubBranches = (
    projectId: string,
    waveId: string,
    input: StartSyncParentRequest = { pushRemote: true, reverifyAfterSync: false },
  ): StartSyncParentResponse =>
    parentSyncCoordinator.startSyncParentToSubBranches(projectId, waveId, input);

  const refreshParentSyncStatus = (projectId: string, waveId: string) =>
    parentSyncCoordinator.refreshParentSyncStatus(projectId, waveId);

  const startDesignDocWatch = (projectId: string, waveId: string) => {
    const repoPath = requireProjectRoot(projectId);
    const wave = requireWave(projectId, waveId);
    if (!wave.designDocPath) {
      throw new AppError('DESIGN_DOC_PATH_MISSING', '当前波次未绑定设计文档路径。', 400);
    }
    const state = designDocWatcher.watchWave({
      waveId: wave.id,
      repoPath,
      baseCommit: wave.baseCommit,
      designDocPath: wave.designDocPath,
      getTasks: () => deps.repo.listTasksByWave(wave.id),
    });
    designDocWatchProjects.set(wave.id, projectId);
    return state;
  };

  const stopDesignDocWatch = (waveId: string) => {
    designDocWatchProjects.delete(waveId);
    return designDocWatcher.unwatchWave(waveId);
  };

  const getDesignDocWatchState = (waveId: string) => designDocWatcher.getState(waveId);

  return {
    createWave: waveCrudOps.createWave,
    listWaves: waveCrudOps.listWaves,
    getWaveDetail: waveCrudOps.getWaveDetail,
    updateWaveStatus: waveCrudOps.updateWaveStatus,
    deleteWave: waveCrudOps.deleteWave,
    upsertTask: waveCrudOps.upsertTask,
    updateTaskStatus: waveCrudOps.updateTaskStatus,
    preflightWave: waveCrudOps.preflightWave,
    syncLocalParentBranch: waveCrudOps.syncLocalParentBranch,
    launchCloudTasks: cloudLaunchOps.launchCloudTasks,
    launchLocalTasks: localLaunchOps.launchLocalTasks,
    verifyTask,
    startVerifyTask,
    dryRunMergeWave,
    startDryRunMergeWave,
    logStreams: verificationCoordinator.logStreams,
    mergeWave: waveMergeOps.mergeWave,
    rollbackWaveMerge: waveMergeOps.rollbackWaveMerge,
    pollCloudTasks: cloudPollingOps.pollCloudTasks,
    sendTaskFollowUp: cloudFollowUpOps.sendTaskFollowUp,
    feedbackTaskFailure: cloudFollowUpOps.feedbackTaskFailure,
    resolveTaskApproval: cloudFollowUpOps.resolveTaskApproval,
    planDesignDocDiff: designDocDeltaOps.planDesignDocDiff,
    dispatchDesignDocDelta: designDocDeltaOps.dispatchDesignDocDelta,
    closeTask,
    reopenTask,
    cleanupMergedTasks,
    syncTaskCloudSession,
    listWaveTimeline,
    addWaveTimelineNote,
    openCoordinatorSession,
    startSyncParentToSubBranches,
    refreshParentSyncStatus,
    startDesignDocWatch,
    stopDesignDocWatch,
    getDesignDocWatchState,
    closeDesignDocWatchers: () => {
      designDocWatchProjects.clear();
      designDocWatcher.close();
    },
  };
}

export type BranchOrchestrationService = ReturnType<typeof createBranchOrchestrationService>;
