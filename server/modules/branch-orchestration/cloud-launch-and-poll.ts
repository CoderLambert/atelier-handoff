/**
 * @file 分支编排云端任务批量发射与会话巡检采样协调器。
 * @implementation 负责 launchCloudTasks（冲突/Preflight 门禁、inFlightLaunch 互斥、逐项持久化）与 pollCloudTasks（单任务超时/错误隔离、三信号稳态检测及远端 Git 状态同步）。
 * @updated 2026-12-26T02:45:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskCard,
  BranchWaveDetail,
  GitPreflightResult,
  LaunchWaveCloudTasksRequest,
  LaunchWaveCloudTasksResponse,
  OrchestrationWave,
  PollWaveCloudSessionsRequest,
  PollWaveCloudSessionsResponse,
} from '#shared/branch-orchestration/index.js';
import type { CloudSessionLaunchResultItem } from '#shared/desktop/cloud-sessions.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import {
  cloudSessionProviders,
  createDesktopBrowserSessionDriver,
  launchCloudSession,
  type CloudSessionBrowserDriver,
  type CloudSessionProvider,
  type LaunchCloudSessionRequest,
} from '#server/modules/cloud-sessions/index.js';
import { classifyBrowserPollError, type createCloudSessionWatcher } from './cloud-watcher.js';
import { detectWaveConflicts } from './conflict-radar.js';
import { inspectRemoteBranchGitState } from './preview-runner.js';
import {
  LAUNCHABLE_CLOUD_TASK_STATUSES,
  mapLaunchStatusToTaskStatus,
  sleepWithAbort,
  type PollCloudTasksInternalOptions,
} from './service-types.js';
import { recordSimpleWaveEvent } from './timeline.js';

export interface CloudLaunchAndPollDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly watcher: ReturnType<typeof createCloudSessionWatcher>;
  readonly inFlightLaunch: Set<string>;
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly requireProjectRoot: (projectId: string) => string;
  readonly requireWave: (projectId: string, waveId: string) => OrchestrationWave;
  readonly buildWaveDetail: (wave: OrchestrationWave) => BranchWaveDetail;
  readonly runPreflight: (options: {
    repoPath: string;
    parentBranch: string;
  }) => Promise<GitPreflightResult>;
  readonly launchCloudBatch?: (
    tasks: readonly LaunchCloudSessionRequest[],
    projectId: string,
    options: { staggerMs: number; signal?: AbortSignal },
  ) => Promise<CloudSessionLaunchResultItem[]>;
  readonly createDriver: (options: {
    projectId: string;
    runId: string;
    allowedOrigins?: readonly string[];
    writeOrigins?: readonly string[];
    navigationOrigins?: readonly string[];
  }) => CloudSessionBrowserDriver;
  readonly onMutation?: (projectId: string, waveId: string, reason: string) => void;
  readonly now: () => string;
}

export function createCloudLaunchAndPollOps(deps: CloudLaunchAndPollDeps) {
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

  async function launchCloudTasks(
    projectId: string,
    waveId: string,
    input: LaunchWaveCloudTasksRequest,
    signal?: AbortSignal,
  ): Promise<LaunchWaveCloudTasksResponse> {
    const repoPath = deps.requireProjectRoot(projectId);
    const wave = deps.requireWave(projectId, waveId);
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

    const preflight = await deps.runPreflight({ repoPath, parentBranch: wave.parentBranch });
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

    try {
      if (deps.launchCloudBatch) {
        results = await deps.launchCloudBatch(launchTasks, projectId, {
          staggerMs: input.staggerMs,
          signal,
        });
        const timestamp = deps.now();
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
          if (task) persistLaunchedItem(task, item, provider, input, deps.now());
        }
      }
    } finally {
      for (const id of lockedTaskIds) deps.inFlightLaunch.delete(id);
    }
    deps.onMutation?.(projectId, wave.id, 'launch_cloud');

    if (wave.status === 'planning' && results.length > 0) {
      deps.repo.updateWaveStatus(projectId, wave.id, 'active', deps.now());
    }

    const updatedWave = deps.requireWave(projectId, wave.id);
    return {
      preflight,
      results,
      detail: deps.buildWaveDetail(updatedWave),
    };
  }

  async function pollCloudTasks(
    projectId: string,
    waveId: string,
    input: PollWaveCloudSessionsRequest = {},
    signal?: AbortSignal,
    internal?: PollCloudTasksInternalOptions,
  ): Promise<PollWaveCloudSessionsResponse> {
    const wave = deps.requireWave(projectId, waveId);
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
        const driver = deps.createDriver({
          projectId,
          runId: randomUUID(),
          allowedOrigins: [...provider.navigationOrigins],
          writeOrigins: [...provider.writeOrigins],
          navigationOrigins: [...provider.navigationOrigins],
        });

        const outcome = await deps.watcher.pollTask({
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

        const timestamp = deps.now();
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

        const prevCommit = task.gitState?.latestCommit;
        const nextCommit = nextGitState?.latestCommit;
        deps.repo.upsertTask({
          ...task,
          status: outcome.status,
          cloudBinding: nextCloudBinding,
          pendingApproval: outcome.pendingApproval,
          ...(nextGitState !== undefined ? { gitState: nextGitState } : {}),
          updatedAt: timestamp,
        });
        if (nextCommit && nextCommit !== prevCommit) {
          recordSimpleWaveEvent(
            deps.repo,
            wave.id,
            'git',
            prevCommit ? 'remote_commit_advanced' : 'remote_branch_detected',
            'cloud-agent',
            prevCommit
              ? `远端分支推进新提交：${task.branchName}`
              : `检测到远端分支首次提交：${task.branchName}`,
            timestamp,
            {
              taskId: task.id,
              summary: `${prevCommit ? `${prevCommit.slice(0, 8)} → ` : ''}${nextCommit.slice(0, 8)}`,
              commitSha: nextCommit,
            },
          );
        }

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
      polledAt: deps.now(),
      results,
      detail: deps.buildWaveDetail(deps.requireWave(projectId, wave.id)),
    };
  }

  return {
    launchCloudTasks,
    pollCloudTasks,
  };
}
