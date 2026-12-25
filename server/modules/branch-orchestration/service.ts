/**
 * @file 实现并行分支编排工作台的核心业务服务。
 * @implementation 协调波次原子创建、LocalGit 基线 SHA 解析与分支名校验、exclusivePaths 冲突状态自动同步、云端 Git Preflight 门禁以及逐项持久化的云端批量发射。
 * @updated 2026-12-25T10:15:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskCard,
  BranchTaskStatus,
  BranchWaveDetail,
  CleanupMergedTasksResponse,
  CloseBranchTaskResponse,
  CreateBranchTaskInput,
  CreateWaveRequest,
  DispatchDesignDocDeltaRequest,
  DispatchDesignDocDeltaResponse,
  DryRunMergeWaveRequest,
  DryRunMergeWaveResponse,
  FeedbackTaskFailureRequest,
  GitPreflightResult,
  LaunchWaveCloudTasksRequest,
  LaunchWaveCloudTasksResponse,
  MergeWaveRequest,
  MergeWaveResponse,
  OrchestrationWave,
  OrchestrationWaveStatus,
  PlanDesignDocDiffRequest,
  PlanDesignDocDiffResponse,
  PollWaveCloudSessionsRequest,
  PollWaveCloudSessionsResponse,
  ResolveCloudTaskApprovalRequest,
  RollbackWaveMergeRequest,
  RollbackWaveMergeResponse,
  SendCloudTaskFollowUpRequest,
  SyncCloudSessionRequest,
  SendCloudTaskFollowUpResponse,
  VerifyBranchTaskRequest,
  VerifyBranchTaskResponse,
} from '#shared/branch-orchestration/index.js';
import type { CloudSessionLaunchResultItem } from '#shared/desktop/cloud-sessions.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { LocalGit } from '#server/modules/git/index.js';
import {
  cloudSessionProviders,
  createDesktopBrowserSessionDriver,
  isOriginAllowed,
  launchCloudSession,
  parseOpenTabResult,
  type CloudSessionBrowserDriver,
  type CloudSessionProvider,
  type LaunchCloudSessionRequest,
} from '#server/modules/cloud-sessions/index.js';
import { detectWaveConflicts } from './conflict-radar.js';
import { runCloudGitPreflight } from './git-preflight.js';
import { isValidGitRefName } from './git-ref.js';
import {
  dryRunMergeWave as runDryRunMergeWave,
  mergeWaveToParent,
  rollbackWaveMerge as runRollbackWaveMerge,
} from './merge-coordinator.js';
import {
  buildVerificationFailureFeedbackPrompt,
  classifyBrowserPollError,
  createCloudSessionWatcher,
  remoteApproveLowRiskCloudAction,
  sendCloudFollowUpPrompt,
} from './cloud-watcher.js';
import { computeDesignDocDiffPlan } from './design-doc-diff.js';
import { inspectRemoteBranchGitState, runBranchPreviewVerification } from './preview-runner.js';

const LAUNCHABLE_CLOUD_TASK_STATUSES: ReadonlySet<BranchTaskStatus> = new Set([
  'draft',
  'conflict_blocked',
  'failed',
  'fallback_clipboard',
  'needs_human_auth',
]);

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface BranchOrchestrationServiceDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly resolveWorktreeRoot?: () => string;
  readonly resolveBaseCommit?: (repoPath: string, parentBranch: string) => Promise<string>;
  readonly runPreflight?: (options: {
    repoPath: string;
    parentBranch: string;
  }) => Promise<GitPreflightResult>;
  readonly launchCloudBatch?: (
    tasks: readonly LaunchCloudSessionRequest[],
    projectId: string,
    options: { staggerMs: number; signal?: AbortSignal },
  ) => Promise<CloudSessionLaunchResultItem[]>;
  readonly createDriver?: (options: {
    projectId: string;
    runId: string;
    allowedOrigins?: readonly string[];
    writeOrigins?: readonly string[];
    navigationOrigins?: readonly string[];
  }) => CloudSessionBrowserDriver;
  readonly hooks?: {
    readonly onHeavyOpStart?: (projectId: string) => void;
    readonly onHeavyOpEnd?: (projectId: string) => void;
    readonly onMutation?: (projectId: string, waveId: string, reason: string) => void;
  };
  readonly nowMs?: () => number;
  readonly now?: () => string;
}

export interface PollCloudTasksInternalOptions {
  readonly includePrefilled?: boolean;
  readonly skipGitFetch?: boolean;
  readonly taskStaggerMs?: number;
  readonly taskTimeoutMs?: number;
}

async function defaultResolveBaseCommit(repoPath: string, parentBranch: string): Promise<string> {
  const git = await LocalGit.open(repoPath);
  const oid = await git.oid(`refs/heads/${parentBranch}`);
  if (!oid) {
    throw new AppError(
      'GIT_BASE_MISSING',
      `找不到本地父分支 ${parentBranch} 对应的基线提交。`,
      409,
    );
  }
  return oid;
}

function mapLaunchStatusToTaskStatus(
  status: CloudSessionLaunchResultItem['status'],
): BranchTaskStatus {
  switch (status) {
    case 'prefilled':
      return 'prefilled';
    case 'sent':
      return 'running';
    case 'needs_human_auth':
      return 'needs_human_auth';
    case 'fallback_clipboard':
      return 'fallback_clipboard';
    case 'failed':
      return 'failed';
  }
}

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
    ((opts: { projectId: string; runId: string; allowedOrigins?: string[] }) =>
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

  function buildWaveDetail(wave: OrchestrationWave): BranchWaveDetail {
    const tasks = deps.repo.listTasksByWave(wave.id);
    const conflicts = detectWaveConflicts(tasks);
    return { wave, tasks, conflicts };
  }

  function persistLaunchedItem(
    task: BranchTaskCard,
    item: CloudSessionLaunchResultItem,
    provider: CloudSessionProvider,
    input: LaunchWaveCloudTasksRequest,
    timestamp: string,
  ): void {
    const nextStatus = mapLaunchStatusToTaskStatus(item.status);
    const prevCloud = task.cloudBinding;
    const isNewTab = Boolean(item.tabId && item.tabId !== prevCloud?.tabId);
    deps.repo.upsertTask({
      ...task,
      status: nextStatus,
      cloudBinding: {
        providerId: item.providerId,
        entryUrl: prevCloud?.entryUrl ?? provider.entryUrl,
        sessionKind: input.sessionKind,
        launchMode: input.mode,
        repoConnected: prevCloud?.repoConnected ?? false,
        remoteBranchName: prevCloud?.remoteBranchName,
        tabId: item.tabId ?? prevCloud?.tabId,
        // Never inherit a stale sessionUrl or digest from a previous launch when a brand-new tab is opened.
        sessionUrl: isNewTab ? item.sessionUrl : (item.sessionUrl ?? prevCloud?.sessionUrl),
        turnCount: isNewTab
          ? item.status === 'sent'
            ? 1
            : 0
          : item.status === 'sent'
            ? (prevCloud?.turnCount ?? 0) + 1
            : (prevCloud?.turnCount ?? 0),
        maxTurns: prevCloud?.maxTurns ?? 3,
        lastAssistantDigest: isNewTab ? undefined : prevCloud?.lastAssistantDigest,
      },
      updatedAt: timestamp,
    });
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
    const repoPath = requireProjectRoot(input.projectId);
    const baseCommit = await resolveBaseCommit(repoPath, input.parentBranch);
    const timestamp = now();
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
      exclusivePaths: task.exclusivePaths,
      sharedAppendPaths: task.sharedAppendPaths,
      verificationCommands: task.verificationCommands,
      promptText: task.promptText,
      dependsOnTaskIds: task.dependsOnTaskIds,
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

    return buildWaveDetail(wave);
  }

  function listWaves(projectId: string): OrchestrationWave[] {
    requireProjectRoot(projectId);
    return deps.repo.listWavesByProject(projectId);
  }

  function getWaveDetail(projectId: string, waveId: string): BranchWaveDetail {
    const wave = requireWave(projectId, waveId);
    return buildWaveDetail(wave);
  }

  function updateWaveStatus(
    projectId: string,
    waveId: string,
    status: OrchestrationWaveStatus,
    checkpointCommit?: string | null,
  ): BranchWaveDetail {
    requireWave(projectId, waveId);
    deps.repo.updateWaveStatus(projectId, waveId, status, now(), checkpointCommit);
    return getWaveDetail(projectId, waveId);
  }

  function deleteWave(projectId: string, waveId: string): boolean {
    requireWave(projectId, waveId);
    for (const task of deps.repo.listTasksByWave(waveId)) {
      watcher.clearTask(task.id);
    }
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
    const wave = requireWave(projectId, waveId);
    const timestamp = now();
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
      exclusivePaths: input.exclusivePaths,
      sharedAppendPaths: input.sharedAppendPaths,
      verificationCommands: input.verificationCommands,
      promptText: input.promptText,
      dependsOnTaskIds: input.dependsOnTaskIds,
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
    return buildWaveDetail(wave);
  }

  function updateTaskStatus(
    projectId: string,
    waveId: string,
    taskId: string,
    status: BranchTaskStatus,
  ): BranchWaveDetail {
    const wave = requireWave(projectId, waveId);
    const timestamp = now();
    const updated = deps.repo.updateTaskStatus(wave.id, taskId, status, timestamp);
    if (!updated) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `未找到分支任务：${taskId}`, 404);
    }
    reconcileConflictStatuses(wave.id, timestamp);
    hooks?.onMutation?.(projectId, wave.id, 'status_updated');
    return buildWaveDetail(wave);
  }

  async function preflightWave(projectId: string, waveId: string): Promise<GitPreflightResult> {
    const repoPath = requireProjectRoot(projectId);
    const wave = requireWave(projectId, waveId);
    const result = await runPreflight({ repoPath, parentBranch: wave.parentBranch });
    const tasks = deps.repo.listTasksByWave(wave.id);
    const timestamp = now();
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

  async function launchCloudTasks(
    projectId: string,
    waveId: string,
    input: LaunchWaveCloudTasksRequest,
    signal?: AbortSignal,
  ): Promise<LaunchWaveCloudTasksResponse> {
    const repoPath = requireProjectRoot(projectId);
    const wave = requireWave(projectId, waveId);
    const provider = cloudSessionProviders.get(input.providerId);
    if (!provider) {
      throw new AppError(
        'CLOUD_SESSION_PROVIDER_NOT_FOUND',
        `不支持的云端会话提供方：${input.providerId}`,
        400,
      );
    }

    const allTasks = deps.repo.listTasksByWave(wave.id);
    const requestedIds = input.taskIds ? new Set(input.taskIds) : null;
    const targets = allTasks.filter((task) => {
      if (task.executor !== 'cloud-web') return false;
      if (task.status === 'closed' || task.status === 'merged') return false;
      if (requestedIds !== null) return requestedIds.has(task.id);
      return LAUNCHABLE_CLOUD_TASK_STATUSES.has(task.status);
    });

    if (targets.length === 0) {
      throw new AppError('BRANCH_NO_CLOUD_TASKS', '当前波次没有可发射的云端分支任务。', 400);
    }

    const conflicts = detectWaveConflicts(allTasks);
    const targetIds = new Set(targets.map((task) => task.id));
    const blockingConflicts = conflicts.filter(
      (conflict) => targetIds.has(conflict.taskAId) || targetIds.has(conflict.taskBId),
    );
    if (blockingConflicts.length > 0) {
      throw new AppError(
        'BRANCH_PATH_CONFLICT',
        `检测到 ${blockingConflicts.length} 处 exclusivePaths 路径冲突，请先调整路径边界、建立串行依赖或关闭冲突任务后再发射。`,
        409,
      );
    }

    const preflight = await runPreflight({ repoPath, parentBranch: wave.parentBranch });
    if (!preflight.ok) {
      const hint = preflight.issues[0]?.suggestedCommand
        ? ` 建议执行：${preflight.issues[0].suggestedCommand}`
        : '';
      throw new AppError(
        'BRANCH_GIT_PREFLIGHT_FAILED',
        `${preflight.issues[0]?.message ?? '云端 Git Preflight 校验未通过。'}${hint}`,
        409,
      );
    }

    const launchTasks: LaunchCloudSessionRequest[] = targets.map((task) => ({
      branchName: task.branchName,
      promptText: task.promptText,
      entryUrl: task.cloudBinding?.entryUrl ?? provider.entryUrl,
      provider,
      sessionKind: input.sessionKind,
      mode: input.mode,
      activate: false,
      signal,
    }));

    const taskByBranch = new Map(targets.map((task) => [task.branchName, task]));
    let results: CloudSessionLaunchResultItem[];

    const lockedTaskIds: string[] = [];
    for (const task of targets) {
      if (inFlightLaunch.has(task.id)) {
        for (const id of lockedTaskIds) inFlightLaunch.delete(id);
        throw new AppError(
          'BRANCH_LAUNCH_IN_FLIGHT',
          `分支任务 ${task.branchName} 正在启动中，请勿重复并发派发。`,
          409,
        );
      }
      inFlightLaunch.add(task.id);
      lockedTaskIds.push(task.id);
    }

    try {
      if (deps.launchCloudBatch) {
        results = await deps.launchCloudBatch(launchTasks, projectId, {
          staggerMs: input.staggerMs,
          signal,
        });
        const timestamp = now();
        for (const item of results) {
          const task = taskByBranch.get(item.branchName);
          if (task) persistLaunchedItem(task, item, provider, input, timestamp);
        }
      } else {
        const driver = createDesktopBrowserSessionDriver({
          projectId,
          runId: randomUUID(),
          writeOrigins: provider.writeOrigins,
          navigationOrigins: provider.navigationOrigins,
        });
        results = [];
        for (let i = 0; i < launchTasks.length; i += 1) {
          signal?.throwIfAborted();
          if (i > 0 && input.staggerMs > 0) {
            await sleepWithAbort(input.staggerMs, signal);
          }
          const reqTask = launchTasks[i];
          if (!reqTask) continue;
          const launched = await launchCloudSession(reqTask, driver);
          const item: CloudSessionLaunchResultItem = { ...launched };
          results.push(item);
          const task = taskByBranch.get(item.branchName);
          if (task) persistLaunchedItem(task, item, provider, input, now());
        }
      }
    } finally {
      for (const id of lockedTaskIds) inFlightLaunch.delete(id);
    }
    hooks?.onMutation?.(projectId, wave.id, 'launch_cloud');

    if (wave.status === 'planning' && results.length > 0) {
      deps.repo.updateWaveStatus(projectId, wave.id, 'active', now());
    }

    const updatedWave = requireWave(projectId, wave.id);
    return {
      preflight,
      results,
      detail: buildWaveDetail(updatedWave),
    };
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

  async function verifyTask(
    projectId: string,
    waveId: string,
    taskId: string,
    input: VerifyBranchTaskRequest = {},
    signal?: AbortSignal,
  ): Promise<VerifyBranchTaskResponse> {
    const repoPath = requireProjectRoot(projectId);
    const worktreeRoot = requireWorktreeRoot();
    const wave = requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `未找到分支任务：${taskId}`, 404);
    }

    deps.repo.updateTaskStatus(wave.id, task.id, 'verifying', now());
    hooks?.onMutation?.(projectId, wave.id, 'verify_started');

    return withHeavyOp(projectId, async () => {
      try {
        const result = await runBranchPreviewVerification({
          repoPath,
          worktreeRoot,
          baseCommit: task.baseCommit,
          parentBranch: wave.parentBranch,
          branchName: task.branchName,
          remoteBranchName: task.cloudBinding?.remoteBranchName,
          remoteName: input.remoteName,
          fetchRemote: input.fetchRemote,
          exclusivePaths: task.exclusivePaths,
          sharedAppendPaths: task.sharedAppendPaths,
          verificationCommands: task.verificationCommands,
          commandTimeoutMs: input.commandTimeoutMs,
          signal,
        });

        const finishedAt = now();
        const nextStatus: BranchTaskStatus = result.ok
          ? 'verified'
          : result.outOfScopeFiles.length > 0
            ? 'needs_human_review'
            : 'failed';
        const updatedTask: BranchTaskCard = {
          ...task,
          status: nextStatus,
          gitState: {
            remoteBranchExists: true,
            latestCommit: result.headCommit,
            aheadOfParent: (
              await inspectRemoteBranchGitState({
                repoPath,
                remoteName: input.remoteName,
                branchName: (task.cloudBinding?.remoteBranchName ?? task.branchName).trim(),
                baseCommit: task.baseCommit,
                parentBranch: wave.parentBranch,
                fetchRemote: false,
                signal,
              })
            ).aheadOfParent,
            behindParent: task.gitState?.behindParent ?? 0,
            outOfScopeFiles: result.outOfScopeFiles,
            lastFetchedAt: finishedAt,
          },
          updatedAt: finishedAt,
        };
        deps.repo.upsertTask(updatedTask);

        let finalTask = updatedTask;
        let feedbackSent: boolean | undefined;
        let feedbackError: string | undefined;

        if (
          !result.ok &&
          input.autoFeedbackOnFailure &&
          updatedTask.executor === 'cloud-web' &&
          updatedTask.cloudBinding?.tabId
        ) {
          if (updatedTask.cloudBinding.turnCount >= updatedTask.cloudBinding.maxTurns) {
            finalTask = {
              ...updatedTask,
              status: 'needs_human_review',
              updatedAt: now(),
            };
            deps.repo.upsertTask(finalTask);
            feedbackSent = false;
          } else {
            try {
              const promptText = buildVerificationFailureFeedbackPrompt({
                branchName: updatedTask.branchName,
                exclusivePaths: updatedTask.exclusivePaths,
                commandResults: result.commandResults,
                outOfScopeFiles: result.outOfScopeFiles,
              });
              await sendTaskFollowUp(projectId, wave.id, updatedTask.id, { promptText }, signal);
              finalTask = deps.repo.getTask(wave.id, updatedTask.id) ?? updatedTask;
              feedbackSent = true;
            } catch (fbError) {
              if (signal?.aborted) throw fbError;
              feedbackSent = false;
              feedbackError = fbError instanceof Error ? fbError.message : String(fbError);
            }
          }
        }

        return {
          ok: result.ok,
          task: finalTask,
          detail: buildWaveDetail(requireWave(projectId, wave.id)),
          headCommit: result.headCommit,
          changedFiles: result.changedFiles,
          outOfScopeFiles: result.outOfScopeFiles,
          lockfileChanged: result.lockfileChanged,
          commandResults: result.commandResults,
          ...(feedbackSent !== undefined ? { feedbackSent } : {}),
          ...(feedbackError !== undefined ? { feedbackError } : {}),
        };
      } catch (error) {
        deps.repo.updateTaskStatus(wave.id, task.id, 'failed', now());
        throw error;
      } finally {
        hooks?.onMutation?.(projectId, wave.id, 'verify_finished');
      }
    });
  }

  async function dryRunMergeWave(
    projectId: string,
    waveId: string,
    input: DryRunMergeWaveRequest = {},
    signal?: AbortSignal,
  ): Promise<DryRunMergeWaveResponse> {
    const repoPath = requireProjectRoot(projectId);
    const worktreeRoot = requireWorktreeRoot();
    const wave = requireWave(projectId, waveId);
    return withHeavyOp(projectId, async () => {
      const allTasks = deps.repo.listTasksByWave(wave.id);
      const requestedIds = input.taskIds ? new Set(input.taskIds) : null;
      const targets = allTasks
        .filter((task) => {
          if (task.status === 'closed' || task.status === 'merged') return false;
          if (requestedIds !== null) return requestedIds.has(task.id);
          return task.status === 'verified';
        })
        .map((task) => ({
          taskId: task.id,
          branchName: task.branchName,
          remoteBranchName: task.cloudBinding?.remoteBranchName,
        }));

      if (targets.length === 0) {
        throw new AppError(
          'BRANCH_NO_VERIFIED_TASKS',
          '当前波次没有已通过单分支验证的可预合并任务。',
          409,
        );
      }

      return runDryRunMergeWave({
        repoPath,
        worktreeRoot,
        parentBranch: wave.parentBranch,
        remoteName: input.remoteName,
        targets,
        runIntegrationCommands: input.runIntegrationCommands,
        commandTimeoutMs: input.commandTimeoutMs,
        signal,
      });
    });
  }

  async function mergeWave(
    projectId: string,
    waveId: string,
    input: MergeWaveRequest = {},
    signal?: AbortSignal,
  ): Promise<MergeWaveResponse> {
    const repoPath = requireProjectRoot(projectId);
    const worktreeRoot = requireWorktreeRoot();
    const wave = requireWave(projectId, waveId);
    return withHeavyOp(projectId, async () => {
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
      deps.repo.updateWaveStatus(projectId, wave.id, 'verifying', now());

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
            deps.repo.updateWaveStatus(projectId, wave.id, 'verifying', now(), checkpointCommit);
          },
          signal,
        });

        const timestamp = now();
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

        return {
          ...merged,
          detail: buildWaveDetail(requireWave(projectId, wave.id)),
        };
      } catch (error) {
        const recoveryFailed =
          error instanceof AppError && error.code === 'GIT_PARTIAL_MERGE_RECOVERY_FAILED';
        deps.repo.updateWaveStatus(
          projectId,
          wave.id,
          'active',
          now(),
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
    const repoPath = requireProjectRoot(projectId);
    const wave = requireWave(projectId, waveId);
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

    const timestamp = now();
    for (const task of deps.repo.listTasksByWave(wave.id)) {
      if (task.status === 'merged') {
        deps.repo.updateTaskStatus(wave.id, task.id, 'verified', timestamp);
      }
    }
    deps.repo.updateWaveStatus(projectId, wave.id, 'active', timestamp, null);
    return {
      ...result,
      detail: buildWaveDetail(requireWave(projectId, wave.id)),
    };
  }

  async function pollCloudTasks(
    projectId: string,
    waveId: string,
    input: PollWaveCloudSessionsRequest = {},
    signal?: AbortSignal,
    internal?: PollCloudTasksInternalOptions,
  ): Promise<PollWaveCloudSessionsResponse> {
    const wave = requireWave(projectId, waveId);
    const repoPath = deps.resolveProjectRoot(projectId) ?? undefined;
    const allTasks = deps.repo.listTasksByWave(wave.id);
    const requestedIds = input.taskIds ? new Set(input.taskIds) : null;
    const targets = allTasks.filter((task) => {
      if (task.executor !== 'cloud-web' || !task.cloudBinding?.tabId) return false;
      if (requestedIds !== null) return requestedIds.has(task.id);
      const isActivePollable =
        task.status === 'running' ||
        task.status === 'needs_approval' ||
        task.status === 'needs_human_auth' ||
        (Boolean(internal?.includePrefilled) && task.status === 'prefilled');
      const isMonitorRefreshable =
        Boolean(input.captureThumbnails) &&
        (task.status === 'ready_for_verify' ||
          task.status === 'needs_human_review' ||
          task.status === 'verified');
      return isActivePollable || isMonitorRefreshable;
    });

    const results: PollWaveCloudSessionsResponse['results'] = [];
    for (let idx = 0; idx < targets.length; idx += 1) {
      const task = targets[idx];
      if (!task) continue;
      signal?.throwIfAborted();
      if (idx > 0 && internal?.taskStaggerMs && internal.taskStaggerMs > 0) {
        await sleepWithAbort(internal.taskStaggerMs, signal);
      }
      const binding = task.cloudBinding;
      if (!binding?.tabId) continue;
      const provider = cloudSessionProviders.get(binding.providerId);
      if (!provider) continue;
      let taskAbort: AbortController | null = null;
      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      let onOuterAbort: (() => void) | null = null;
      try {
        let pollSignal = signal;
        if (internal?.taskTimeoutMs && internal.taskTimeoutMs > 0) {
          taskAbort = new AbortController();
          onOuterAbort = () => taskAbort?.abort(signal?.reason);
          signal?.addEventListener('abort', onOuterAbort, { once: true });
          timeoutHandle = setTimeout(() => {
            taskAbort?.abort(new Error('单任务巡检超时'));
          }, internal.taskTimeoutMs);
          pollSignal = taskAbort.signal;
        }
        const driver = createDriver({
          projectId,
          runId: randomUUID(),
          allowedOrigins: [...provider.navigationOrigins],
          writeOrigins: [...provider.writeOrigins],
          navigationOrigins: [...provider.navigationOrigins],
        });

        const outcome = await watcher.pollTask({
          task,
          provider,
          driver,
          repoPath,
          remoteName: input.remoteName,
          settleMs: input.settleMs,
          captureThumbnail: input.captureThumbnails,
          skipGitFetch: internal?.skipGitFetch,
          signal: pollSignal,
        });

        const timestamp = now();
        const nextCloudBinding = {
          ...binding,
          ...(outcome.sessionUrl ? { sessionUrl: outcome.sessionUrl } : {}),
          ...(outcome.digest ? { lastAssistantDigest: outcome.digest } : {}),
        };
        let nextGitState = task.gitState;
        if (repoPath && !internal?.skipGitFetch) {
          const targetBranch = (binding.remoteBranchName ?? task.branchName).trim();
          const inspected = await inspectRemoteBranchGitState({
            repoPath,
            remoteName: input.remoteName,
            branchName: targetBranch,
            baseCommit: task.baseCommit,
            parentBranch: wave.parentBranch,
            fetchRemote: !outcome.newCommit,
            signal: pollSignal,
          });
          nextGitState = {
            remoteBranchExists: inspected.remoteBranchExists || Boolean(outcome.newCommit),
            ...(outcome.newCommit || inspected.latestCommit
              ? { latestCommit: outcome.newCommit ?? inspected.latestCommit }
              : {}),
            aheadOfParent: inspected.aheadOfParent,
            behindParent: inspected.behindParent,
            ...(task.gitState?.outOfScopeFiles
              ? { outOfScopeFiles: task.gitState.outOfScopeFiles }
              : {}),
            lastFetchedAt: timestamp,
          };
        } else if (outcome.newCommit) {
          nextGitState = {
            remoteBranchExists: true,
            latestCommit: outcome.newCommit,
            aheadOfParent: task.gitState?.aheadOfParent ?? 1,
            behindParent: task.gitState?.behindParent ?? 0,
            outOfScopeFiles: task.gitState?.outOfScopeFiles,
            lastFetchedAt: timestamp,
          };
        }

        deps.repo.upsertTask({
          ...task,
          status: outcome.status,
          cloudBinding: nextCloudBinding,
          pendingApproval: outcome.pendingApproval,
          ...(nextGitState !== undefined ? { gitState: nextGitState } : {}),
          updatedAt: timestamp,
        });

        results.push({
          taskId: outcome.taskId,
          branchName: outcome.branchName,
          previousStatus: outcome.previousStatus,
          status: outcome.status,
          settled: outcome.settled,
          settledDurationMs: outcome.settledDurationMs,
          ...(outcome.newCommit ? { newCommit: outcome.newCommit } : {}),
          pendingApproval: outcome.pendingApproval,
          ...(outcome.thumbnailDataUrl ? { thumbnailDataUrl: outcome.thumbnailDataUrl } : {}),
          message: outcome.message,
          ...(outcome.digest ? { digest: outcome.digest } : {}),
          ...(outcome.stopButtonPresent !== undefined
            ? { stopButtonPresent: outcome.stopButtonPresent }
            : {}),
          ...(outcome.inputEditable !== undefined ? { inputEditable: outcome.inputEditable } : {}),
          ...(outcome.authHost ? { authHost: outcome.authHost } : {}),
        });
      } catch (error) {
        if (signal?.aborted) throw error;
        const pollErrorKind = classifyBrowserPollError(error);
        results.push({
          taskId: task.id,
          branchName: task.branchName,
          previousStatus: task.status,
          status: task.status,
          settled: false,
          settledDurationMs: 0,
          pendingApproval: task.pendingApproval ?? null,
          message:
            pollErrorKind === 'human_controlled'
              ? '浏览器由用户控制，后台采样已暂停。'
              : `采样失败（已隔离，不影响同波次其他标签）：${error instanceof Error ? error.message : String(error)}`,
          pollErrorKind,
        });
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        if (onOuterAbort) signal?.removeEventListener('abort', onOuterAbort);
      }
    }

    return {
      waveId: wave.id,
      polledAt: now(),
      results,
      detail: buildWaveDetail(requireWave(projectId, wave.id)),
    };
  }

  async function sendTaskFollowUp(
    projectId: string,
    waveId: string,
    taskId: string,
    input: SendCloudTaskFollowUpRequest,
    signal?: AbortSignal,
  ): Promise<SendCloudTaskFollowUpResponse> {
    const wave = requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `找不到分支任务：${taskId}`, 404);
    }
    if (task.status === 'closed' || task.status === 'merged') {
      throw new AppError('BRANCH_TASK_TERMINAL', '已关闭或已合并的分支任务不支持继续追问。', 409);
    }
    if (
      task.executor !== 'cloud-web' ||
      (!task.cloudBinding?.tabId && !task.cloudBinding?.sessionUrl)
    ) {
      throw new AppError(
        'BRANCH_TASK_NOT_CLOUD',
        '该任务尚未绑定云端浏览器标签页或会话链接。',
        409,
      );
    }
    const provider = cloudSessionProviders.get(task.cloudBinding.providerId);
    if (!provider) {
      throw new AppError(
        'CLOUD_PROVIDER_NOT_FOUND',
        `不支持的云端会话提供方：${task.cloudBinding.providerId}`,
        400,
      );
    }

    if (inFlightLaunch.has(task.id)) {
      throw new AppError(
        'BRANCH_LAUNCH_IN_FLIGHT',
        `任务「${task.title}」正在发射或发送追问中，请稍候。`,
        409,
      );
    }
    inFlightLaunch.add(task.id);
    try {
      const driver = createDriver({
        projectId,
        runId: randomUUID(),
        allowedOrigins: [...provider.writeOrigins],
        writeOrigins: [...provider.writeOrigins],
        navigationOrigins: [...provider.navigationOrigins],
      });

      const canReopenSession = Boolean(
        task.cloudBinding.sessionUrl &&
        isOriginAllowed(task.cloudBinding.sessionUrl, provider.writeOrigins),
      );
      let activeTabId = task.cloudBinding.tabId;
      let sent: { turnCount: number } | null = null;

      if (activeTabId) {
        try {
          sent = await sendCloudFollowUpPrompt({
            tabId: activeTabId,
            promptText: input.promptText,
            provider,
            driver,
            turnCount: task.cloudBinding.turnCount,
            maxTurns: task.cloudBinding.maxTurns,
            signal,
          });
        } catch (firstError) {
          const code = firstError instanceof AppError ? firstError.code : undefined;
          const nonRecoverable =
            signal?.aborted ||
            code === 'BRANCH_MAX_TURNS_REACHED' ||
            code === 'BRANCH_EMPTY_PROMPT' ||
            code === 'CLOUD_AUTH_REQUIRED' ||
            classifyBrowserPollError(firstError) === 'human_controlled';
          if (nonRecoverable || !canReopenSession) {
            throw firstError;
          }
        }
      }

      if (!sent) {
        const reopenUrl = task.cloudBinding.sessionUrl;
        if (!reopenUrl || !canReopenSession) {
          throw new AppError(
            'BRANCH_TASK_NOT_CLOUD',
            '原云端标签页已关闭且缺少可恢复的会话链接，请重新发射任务。',
            409,
          );
        }
        const opened = await driver.invoke(
          {
            name: 'browser_open_tab',
            args: {
              url: reopenUrl,
              waitUntil: 'load',
              activate: true,
            },
          },
          signal,
        );
        const reopenedTabId = parseOpenTabResult(opened.text ?? '').tabId;
        if (!reopenedTabId) {
          throw new AppError(
            'CLOUD_REOPEN_FAILED',
            '自动重开云端会话标签页失败，请点击「打开会话」手动接管。',
            502,
          );
        }
        activeTabId = reopenedTabId;
        let lastReopenError: unknown;
        for (let attempt = 0; attempt < 4; attempt += 1) {
          if (attempt > 0) {
            await sleepWithAbort(800, signal);
          }
          try {
            sent = await sendCloudFollowUpPrompt({
              tabId: reopenedTabId,
              promptText: input.promptText,
              provider,
              driver,
              turnCount: task.cloudBinding.turnCount,
              maxTurns: task.cloudBinding.maxTurns,
              signal,
            });
            break;
          } catch (retryError) {
            lastReopenError = retryError;
            if (
              !(retryError instanceof AppError && retryError.code === 'CLOUD_INPUT_NOT_FOUND') ||
              attempt === 3
            ) {
              throw retryError;
            }
          }
        }
        if (!sent) {
          throw lastReopenError;
        }
      }

      watcher.clearTask(task.id);
      const timestamp = now();
      deps.repo.upsertTask({
        ...task,
        status: 'running',
        cloudBinding: {
          ...task.cloudBinding,
          ...(activeTabId ? { tabId: activeTabId } : {}),
          turnCount: sent.turnCount,
        },
        pendingApproval: null,
        updatedAt: timestamp,
      });

      hooks?.onMutation?.(projectId, wave.id, 'follow_up');
      return {
        taskId: task.id,
        status: 'running',
        turnCount: sent.turnCount,
        maxTurns: task.cloudBinding.maxTurns,
        detail: buildWaveDetail(requireWave(projectId, wave.id)),
      };
    } finally {
      inFlightLaunch.delete(task.id);
    }
  }

  async function feedbackTaskFailure(
    projectId: string,
    waveId: string,
    taskId: string,
    input: FeedbackTaskFailureRequest = {},
    signal?: AbortSignal,
  ): Promise<SendCloudTaskFollowUpResponse> {
    const wave = requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `找不到分支任务：${taskId}`, 404);
    }
    const promptText = buildVerificationFailureFeedbackPrompt({
      branchName: task.branchName,
      exclusivePaths: task.exclusivePaths,
      commandResults: input.commandResults ?? [],
      outOfScopeFiles: input.outOfScopeFiles ?? task.gitState?.outOfScopeFiles ?? [],
      extraNote: input.extraNote,
    });
    return sendTaskFollowUp(projectId, wave.id, task.id, { promptText }, signal);
  }

  async function resolveTaskApproval(
    projectId: string,
    waveId: string,
    taskId: string,
    input: ResolveCloudTaskApprovalRequest,
    signal?: AbortSignal,
  ): Promise<BranchWaveDetail> {
    const wave = requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `找不到分支任务：${taskId}`, 404);
    }

    if (input.action === 'remote_approve') {
      if (task.executor !== 'cloud-web' || !task.cloudBinding?.tabId) {
        throw new AppError('BRANCH_TASK_NOT_CLOUD', '该任务尚未绑定云端浏览器标签页。', 409);
      }
      if (!task.pendingApproval) {
        throw new AppError('APPROVAL_NOT_PENDING', '当前任务没有待处理的审批请求。', 409);
      }
      const provider = cloudSessionProviders.get(task.cloudBinding.providerId);
      if (!provider) {
        throw new AppError(
          'CLOUD_PROVIDER_NOT_FOUND',
          `不支持的云端会话提供方：${task.cloudBinding.providerId}`,
          400,
        );
      }
      const driver = createDriver({
        projectId,
        runId: randomUUID(),
        allowedOrigins: [...provider.writeOrigins],
        writeOrigins: [...provider.writeOrigins],
        navigationOrigins: [...provider.navigationOrigins],
      });
      await remoteApproveLowRiskCloudAction({
        tabId: task.cloudBinding.tabId,
        pendingApproval: task.pendingApproval,
        approvalId: input.approvalId,
        actionName: input.actionName,
        provider,
        driver,
        signal,
      });
    }

    watcher.clearTask(task.id);
    const nextStatus: BranchTaskStatus =
      input.action === 'mark_needs_review' ? 'needs_human_review' : 'running';
    deps.repo.upsertTask({
      ...task,
      status: nextStatus,
      pendingApproval: null,
      updatedAt: now(),
    });
    hooks?.onMutation?.(projectId, wave.id, 'approval_resolved');
    return buildWaveDetail(requireWave(projectId, wave.id));
  }

  async function planDesignDocDiff(
    projectId: string,
    waveId: string,
    input: PlanDesignDocDiffRequest = {},
    signal?: AbortSignal,
  ): Promise<PlanDesignDocDiffResponse> {
    const repoPath = requireProjectRoot(projectId);
    const wave = requireWave(projectId, waveId);
    const docPath = input.designDocPath ?? wave.designDocPath;
    if (!docPath) {
      throw new AppError(
        'DESIGN_DOC_PATH_MISSING',
        '当前波次未绑定设计文档路径，请先指定 designDocPath。',
        400,
      );
    }
    const tasks = deps.repo.listTasksByWave(wave.id);
    return computeDesignDocDiffPlan({
      repoPath,
      baseCommit: wave.baseCommit,
      designDocPath: docPath,
      tasks,
      signal,
    });
  }

  async function dispatchDesignDocDelta(
    projectId: string,
    waveId: string,
    input: DispatchDesignDocDeltaRequest,
    signal?: AbortSignal,
  ): Promise<DispatchDesignDocDeltaResponse> {
    const wave = requireWave(projectId, waveId);
    const extendMaxTurns = input.extendMaxTurns ?? true;
    const results: DispatchDesignDocDeltaResponse['results'] = [];

    for (const item of input.items) {
      signal?.throwIfAborted();
      const task = deps.repo.getTask(wave.id, item.taskId);
      if (!task) {
        results.push({
          taskId: item.taskId,
          ok: false,
          status: 'failed',
          error: `找不到分支任务：${item.taskId}`,
        });
        continue;
      }
      if (task.status === 'closed' || task.status === 'merged') {
        results.push({
          taskId: task.id,
          ok: false,
          status: task.status,
          error: '已关闭或已合并的任务不支持增量派发。',
        });
        continue;
      }

      const cloudBinding = task.executor === 'cloud-web' ? task.cloudBinding : undefined;
      const tabId = cloudBinding?.tabId;
      if (cloudBinding && tabId) {
        const binding = cloudBinding;
        if (inFlightLaunch.has(task.id)) {
          results.push({
            taskId: task.id,
            ok: false,
            status: task.status,
            turnCount: binding.turnCount,
            maxTurns: binding.maxTurns,
            error: `任务「${task.title}」正在发射或发送追问中，请稍候。`,
          });
          continue;
        }
        inFlightLaunch.add(task.id);
        try {
          const provider = cloudSessionProviders.get(binding.providerId);
          if (!provider) {
            throw new AppError(
              'CLOUD_PROVIDER_NOT_FOUND',
              `不支持的云端会话提供方：${binding.providerId}`,
              400,
            );
          }

          let effectiveMaxTurns = binding.maxTurns;
          if (extendMaxTurns && binding.turnCount >= effectiveMaxTurns) {
            effectiveMaxTurns = Math.min(20, binding.turnCount + 1);
          }

          const driver = createDriver({
            projectId,
            runId: randomUUID(),
            allowedOrigins: [...provider.writeOrigins],
            writeOrigins: [...provider.writeOrigins],
            navigationOrigins: [...provider.navigationOrigins],
          });

          const sent = await sendCloudFollowUpPrompt({
            tabId,
            promptText: item.promptText,
            provider,
            driver,
            turnCount: binding.turnCount,
            maxTurns: effectiveMaxTurns,
            signal,
          });

          watcher.clearTask(task.id);
          deps.repo.upsertTask({
            ...task,
            status: 'running',
            cloudBinding: {
              ...binding,
              turnCount: sent.turnCount,
              maxTurns: effectiveMaxTurns,
            },
            pendingApproval: null,
            updatedAt: now(),
          });

          results.push({
            taskId: task.id,
            ok: true,
            status: 'running',
            turnCount: sent.turnCount,
            maxTurns: effectiveMaxTurns,
          });
        } catch (error) {
          if (signal?.aborted) throw error;
          results.push({
            taskId: task.id,
            ok: false,
            status: task.status,
            turnCount: binding.turnCount,
            maxTurns: binding.maxTurns,
            error: error instanceof Error ? error.message : String(error),
          });
        } finally {
          inFlightLaunch.delete(task.id);
        }
      } else {
        // Local worktree or not-yet-launched cloud task: append delta note into promptText (preserving new delta).
        const deltaSection = `--- 增量文档变更 ---\n${item.promptText}`.slice(0, 32_000);
        const maxPrefixLen = Math.max(0, 32_000 - deltaSection.length - 2);
        const prefix = task.promptText ? task.promptText.slice(0, maxPrefixLen) : '';
        const mergedPrompt = prefix ? `${prefix}\n\n${deltaSection}` : deltaSection;
        deps.repo.upsertTask({
          ...task,
          promptText: mergedPrompt,
          updatedAt: now(),
        });
        results.push({
          taskId: task.id,
          ok: true,
          status: task.status,
        });
      }
    }

    hooks?.onMutation?.(projectId, wave.id, 'doc_delta_dispatched');
    return {
      results,
      detail: buildWaveDetail(requireWave(projectId, wave.id)),
    };
  }

  function closeTask(projectId: string, waveId: string, taskId: string): CloseBranchTaskResponse {
    const wave = requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `找不到分支任务：${taskId}`, 404);
    }
    watcher.clearTask(task.id);
    const closedTabId = task.cloudBinding?.tabId ?? null;
    const nextCloudBinding = task.cloudBinding
      ? (() => {
          const { tabId: _removedTabId, ...rest } = task.cloudBinding;
          return rest;
        })()
      : undefined;

    const timestamp = now();
    deps.repo.upsertTask({
      ...task,
      status: 'closed',
      ...(nextCloudBinding !== undefined ? { cloudBinding: nextCloudBinding } : {}),
      pendingApproval: null,
      updatedAt: timestamp,
    });
    reconcileConflictStatuses(wave.id, timestamp);
    hooks?.onMutation?.(projectId, wave.id, 'task_closed');

    return {
      taskId: task.id,
      status: 'closed',
      closedTabId,
      detail: buildWaveDetail(requireWave(projectId, wave.id)),
    };
  }

  function reopenTask(projectId: string, waveId: string, taskId: string): BranchWaveDetail {
    const wave = requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `找不到分支任务：${taskId}`, 404);
    }
    if (task.status !== 'closed') {
      throw new AppError('BRANCH_TASK_NOT_CLOSED', '仅已关闭的任务支持重新打开。', 409);
    }
    const timestamp = now();
    watcher.clearTask(task.id);
    deps.repo.upsertTask({
      ...task,
      status: 'draft',
      pendingApproval: null,
      updatedAt: timestamp,
    });
    reconcileConflictStatuses(wave.id, timestamp);
    hooks?.onMutation?.(projectId, wave.id, 'task_reopened');
    return buildWaveDetail(requireWave(projectId, wave.id));
  }

  function cleanupMergedTasks(projectId: string, waveId: string): CleanupMergedTasksResponse {
    const wave = requireWave(projectId, waveId);
    const tasks = deps.repo.listTasksByWave(wave.id);
    const cleanedTaskIds: string[] = [];
    const closedTabIds: string[] = [];
    const timestamp = now();

    for (const task of tasks) {
      if (task.status !== 'merged') continue;
      watcher.clearTask(task.id);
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
      hooks?.onMutation?.(projectId, wave.id, 'merged_tasks_cleaned');
    }
    return {
      cleanedTaskIds,
      closedTabIds,
      detail: buildWaveDetail(requireWave(projectId, wave.id)),
    };
  }

  function syncTaskCloudSession(
    projectId: string,
    waveId: string,
    taskId: string,
    input: SyncCloudSessionRequest,
  ): BranchWaveDetail {
    const wave = requireWave(projectId, waveId);
    const task = deps.repo.getTask(wave.id, taskId);
    if (!task) {
      throw new AppError('BRANCH_TASK_NOT_FOUND', `未找到分支任务：${taskId}`, 404);
    }
    if (!task.cloudBinding) {
      return buildWaveDetail(wave);
    }
    const nextTabId = input.tabId ?? task.cloudBinding.tabId;
    // Lock-once semantics: only fill sessionUrl if not already locked for this launch,
    // so browsing other chats in the sidebar never hijacks the task's authoritative session URL.
    const nextSessionUrl = task.cloudBinding.sessionUrl ?? input.sessionUrl;
    if (nextTabId === task.cloudBinding.tabId && nextSessionUrl === task.cloudBinding.sessionUrl) {
      return buildWaveDetail(wave);
    }
    const timestamp = now();
    deps.repo.upsertTask({
      ...task,
      cloudBinding: {
        ...task.cloudBinding,
        ...(nextTabId ? { tabId: nextTabId } : {}),
        ...(nextSessionUrl ? { sessionUrl: nextSessionUrl } : {}),
      },
      updatedAt: timestamp,
    });
    return buildWaveDetail(requireWave(projectId, wave.id));
  }

  return {
    createWave,
    listWaves,
    getWaveDetail,
    updateWaveStatus,
    deleteWave,
    upsertTask,
    updateTaskStatus,
    preflightWave,
    launchCloudTasks,
    verifyTask,
    dryRunMergeWave,
    mergeWave,
    rollbackWaveMerge,
    pollCloudTasks,
    sendTaskFollowUp,
    feedbackTaskFailure,
    resolveTaskApproval,
    planDesignDocDiff,
    dispatchDesignDocDelta,
    closeTask,
    reopenTask,
    cleanupMergedTasks,
    syncTaskCloudSession,
  };
}

export type BranchOrchestrationService = ReturnType<typeof createBranchOrchestrationService>;
