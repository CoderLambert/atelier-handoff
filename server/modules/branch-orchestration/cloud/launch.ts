/**
 * @file 分支编排云端任务批量发射协调器。
 * @implementation 按预检版本和原标签校验恢复队列，优先绑定与页面草稿全文一致的待恢复任务。重试仅允许指定的失败标签。
 * @updated 2027-01-02T14:50:58+08:00
 */
import { randomUUID } from 'node:crypto';
import { recoverablePrefillTab, retryablePrefillTab } from '#shared/branch-orchestration/index.js';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskCard,
  BranchWaveDetail,
  GitPreflightResult,
  LaunchWaveCloudTasksRequest,
  LaunchWaveCloudTasksResponse,
  OrchestrationWave,
} from '#shared/branch-orchestration/index.js';
import type { CloudSessionLaunchResultItem } from '#shared/desktop/cloud-sessions.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import {
  cloudSessionProviders,
  createDesktopBrowserSessionDriver,
  launchCloudSession,
  type CloudSessionProvider,
  type LaunchCloudSessionRequest,
} from '#server/modules/cloud-sessions/index.js';
import {
  allowBranchGeminiRecheck,
  clearBranchGeminiSubmission,
  registerBranchGeminiSubmission,
} from './gemini-pending.js';
import { detectWaveConflicts } from '../git/conflict-radar.js';
import {
  LAUNCHABLE_CLOUD_TASK_STATUSES,
  mapLaunchStatusToTaskStatus,
  sleepWithAbort,
} from '../service-types.js';

export interface CloudLaunchOpsDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly inFlightLaunch: Set<string>;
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
  readonly createDriver?: (options: {
    projectId: string;
    runId: string;
    allowedOrigins?: readonly string[];
    writeOrigins?: readonly string[];
    navigationOrigins?: readonly string[];
  }) => import('#server/modules/cloud-sessions/index.js').CloudSessionBrowserDriver;
  readonly onMutation?: (projectId: string, waveId: string, reason: string) => void;
  readonly now: () => string;
}

export function createCloudLaunchOps(deps: CloudLaunchOpsDeps) {
  function persistLaunchedItem(
    task: BranchTaskCard,
    item: CloudSessionLaunchResultItem,
    provider: CloudSessionProvider,
    input: LaunchWaveCloudTasksRequest,
    timestamp: string,
  ): void {
    const unconfirmed = item.submissionUnconfirmed === true;
    const nextStatus = unconfirmed
      ? 'needs_human_review'
      : mapLaunchStatusToTaskStatus(item.status);
    const prevCloud = task.cloudBinding;
    const isNewTab = Boolean(item.tabId && item.tabId !== prevCloud?.tabId);
    deps.repo.upsertTask({
      ...task,
      status: nextStatus,
      cloudBinding: {
        providerId: item.providerId,
        submissionUnconfirmed: unconfirmed ? true : undefined,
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
    if (!unconfirmed) clearBranchGeminiSubmission(task.id);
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
    const taskById = new Map(allTasks.map((task) => [task.id, task]));
    const dependencySatisfiedStatuses: ReadonlySet<BranchTaskCard['status']> = new Set([
      'verified',
      'merged',
    ]);
    const requestedIds = input.taskIds ? new Set(input.taskIds) : null;
    const candidates = allTasks.filter((task) => {
      if (task.executor !== 'cloud-web') return false;
      if (task.status === 'closed' || task.status === 'merged') return false;
      if (requestedIds !== null) return requestedIds.has(task.id);
      return LAUNCHABLE_CLOUD_TASK_STATUSES.has(task.status);
    });

    if (candidates.length === 0) {
      throw new AppError('BRANCH_NO_CLOUD_TASKS', '当前波次没有可发射的云端分支任务。', 400);
    }

    if (candidates.some((task) => task.cloudBinding?.submissionUnconfirmed)) {
      throw new AppError('CLOUD_SUBMISSION_UNCONFIRMED', '请先核对原 Gemini 会话的提交结果。', 409);
    }

    const readyTargets: BranchTaskCard[] = [];
    const blockedTargets: Array<{ task: BranchTaskCard; unmet: BranchTaskCard[] }> = [];
    for (const task of candidates) {
      const unmet = task.dependsOnTaskIds
        .map((depId) => taskById.get(depId))
        .filter((dep): dep is BranchTaskCard =>
          Boolean(dep && !dependencySatisfiedStatuses.has(dep.status)),
        );
      if (unmet.length > 0) {
        blockedTargets.push({ task, unmet });
      } else {
        readyTargets.push(task);
      }
    }

    if ((requestedIds !== null && blockedTargets.length > 0) || readyTargets.length === 0) {
      const summary = blockedTargets
        .map(
          ({ task, unmet }) =>
            `${task.branchName}（等待前置任务 ${unmet.map((dep) => dep.branchName).join('、')} 验收或合并）`,
        )
        .join('；');
      throw new AppError(
        'BRANCH_DEPENDENCY_BLOCKED',
        `存在未满足的串行依赖，暂不可发射：${summary}`,
        409,
      );
    }

    const targets = readyTargets;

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

    // Preflight yields to other requests. Revalidate before any task can acquire the launch lock.
    for (const task of targets) {
      const current = deps.repo.getTask(wave.id, task.id);
      if (current?.cloudBinding?.submissionUnconfirmed) {
        throw new AppError(
          'CLOUD_SUBMISSION_UNCONFIRMED',
          '请先核对原 Gemini 会话的提交结果。',
          409,
        );
      }
      if (
        !current ||
        current.status !== task.status ||
        current.updatedAt !== task.updatedAt ||
        current.cloudBinding?.tabId !== task.cloudBinding?.tabId ||
        current.cloudBinding?.sessionUrl !== task.cloudBinding?.sessionUrl ||
        current.cloudBinding?.turnCount !== task.cloudBinding?.turnCount
      ) {
        throw new AppError(
          'BRANCH_LAUNCH_STATE_CHANGED',
          '任务在预检期间发生变化，请刷新后检查发射状态。',
          409,
        );
      }
    }

    const retry = input.retryPrefill;
    if (retry) {
      const [task] = targets;
      if (
        !task ||
        targets.length !== 1 ||
        input.taskIds?.length !== 1 ||
        input.queue ||
        input.mode !== 'prefill' ||
        input.sessionKind !== 'task' ||
        provider.id !== 'gemini-web' ||
        task.updatedAt !== retry.updatedAt ||
        retryablePrefillTab(task) !== retry.tabId ||
        !['planning', 'active'].includes(deps.requireWave(projectId, waveId).status)
      ) {
        throw new AppError(
          'BRANCH_LAUNCH_STATE_CHANGED',
          '原任务或预填标签已变化，请刷新波次。',
          409,
        );
      }
    }
    if (input.queue) {
      const { limit, versions } = input.queue;
      const latest = deps.repo.listTasksByWave(wave.id);
      const occupied = latest.filter(
        (task) =>
          task.executor === 'cloud-web' &&
          !targetIds.has(task.id) &&
          (deps.inFlightLaunch.has(task.id) ||
            ![
              'draft',
              'conflict_blocked',
              'failed',
              'fallback_clipboard',
              'needs_human_auth',
              'verified',
              'merged',
              'closed',
            ].includes(task.status)),
      ).length;
      if (
        !input.taskIds ||
        versions.length !== targets.length ||
        occupied + targets.length > limit ||
        !['planning', 'active'].includes(deps.requireWave(projectId, waveId).status) ||
        targets.some((task) => {
          const version = versions.find((v) => v.id === task.id);
          if (!version || version.updatedAt !== task.updatedAt) return true;
          if (!version.restoreTabId) return !LAUNCHABLE_CLOUD_TASK_STATUSES.has(task.status);
          return (
            input.mode !== 'prefill' ||
            input.providerId !== 'gemini-web' ||
            input.sessionKind !== 'task' ||
            recoverablePrefillTab(task) !== version.restoreTabId
          );
        })
      ) {
        throw new AppError(
          'BRANCH_LAUNCH_STATE_CHANGED',
          '队列任务或并发容量已变化，请刷新波次。',
          409,
        );
      }
    }

    if (input.queue)
      targets.sort((a, b) => Number(b.status === 'prefilled') - Number(a.status === 'prefilled'));
    const launchTasks: LaunchCloudSessionRequest[] = targets.map((task) => ({
      branchName: task.branchName,
      promptText: task.promptText,
      entryUrl: task.cloudBinding?.entryUrl ?? provider.entryUrl,
      provider,
      sessionKind: input.sessionKind,
      mode: input.mode,
      activate: false,
      retryTabId: retry?.tabId,
      signal,
      onGeminiSubmitting: (tabId, checkpoint) => {
        persistLaunchedItem(
          task,
          {
            branchName: task.branchName,
            status: 'failed',
            providerId: provider.id,
            promptText: task.promptText,
            message: '待核对 Gemini 提交结果。',
            tabId,
            submissionUnconfirmed: true,
          },
          provider,
          input,
          deps.now(),
        );
        registerBranchGeminiSubmission(task.id, checkpoint);
      },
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
        const makeDriver = deps.createDriver ?? createDesktopBrowserSessionDriver;
        const driver = makeDriver({
          projectId,
          runId: randomUUID(),
          writeOrigins: provider.writeOrigins,
          navigationOrigins: provider.navigationOrigins,
        });
        const wavePrefills = new Map<string, string>();
        for (const task of allTasks) {
          const binding = task.cloudBinding;
          if (
            task.status === 'prefilled' &&
            binding?.tabId &&
            binding.providerId === provider.id &&
            binding.launchMode === 'prefill' &&
            binding.sessionKind === 'task' &&
            !binding.sessionUrl &&
            !binding.turnCount
          )
            wavePrefills.set(task.promptText, binding.tabId);
        }
        results = [];
        for (let i = 0; i < launchTasks.length; i += 1) {
          signal?.throwIfAborted();
          if (i > 0 && input.staggerMs > 0) {
            await sleepWithAbort(input.staggerMs, signal);
          }
          const reqTask = launchTasks[i];
          if (!reqTask) continue;
          let item: CloudSessionLaunchResultItem;
          try {
            const launched = await launchCloudSession(
              {
                ...reqTask,
                wavePrefills,
                selectRestoredPrefill(text) {
                  if (!input.queue || input.mode !== 'prefill') return;
                  // Gemini can restore the last draft, even when it is last in this batch.
                  const index = launchTasks.findIndex(
                    (candidate, j) =>
                      j > i &&
                      candidate.entryUrl === reqTask.entryUrl &&
                      candidate.promptText === text &&
                      taskByBranch.get(candidate.branchName)?.status === 'prefilled',
                  );
                  const match = launchTasks[index];
                  if (!match) return;
                  launchTasks[index] = reqTask;
                  launchTasks[i] = match;
                  return match.branchName;
                },
              },
              driver,
            );
            item = { ...launched };
          } catch (error) {
            if (signal?.aborted) throw error;
            item = {
              branchName: reqTask.branchName,
              providerId: provider.id,
              status: 'failed',
              promptText: reqTask.promptText,
              message: error instanceof Error ? error.message : String(error),
            };
          }
          results.push(item);
          const task = taskByBranch.get(item.branchName);
          if (task) persistLaunchedItem(task, item, provider, input, deps.now());
        }
      }
    } finally {
      for (const id of lockedTaskIds) {
        allowBranchGeminiRecheck(id);
        deps.inFlightLaunch.delete(id);
      }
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

  return {
    launchCloudTasks,
  };
}
