/**
 * @file 维护分支波次调度器的任务运行时跟踪、可操作事件去重记录与活跃波次摘要聚合。
 * @implementation 管理每个任务的卡死/人工接管/标签失联状态、4 类指纹去重 ActionableEvent 队列与 ActiveBranchWaveSummaryResponse 构建。标记可重试的未发送预填。
 * @updated 2027-01-02T14:50:58+08:00
 */
import { retryablePrefillTab } from '#shared/branch-orchestration/index.js';
import { randomUUID } from 'node:crypto';
import type {
  ActionableEvent,
  ActionableEventKind,
  ActiveBranchWaveSummaryResponse,
  ActiveWaveSummary,
  ActiveWaveTaskSummary,
  BranchTaskCard,
  BranchTaskRuntimeMeta,
  BranchTaskStatus,
  OrchestrationWave,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import type { BranchOrchestrationService } from '../service.js';

export interface BranchWaveSchedulerOptions {
  readonly repo: Pick<BranchOrchestrationRepository, 'listActiveWaves' | 'listTasksByWave'>;
  readonly service: Pick<BranchOrchestrationService, 'pollCloudTasks'>;
  readonly enabled?: boolean;
  readonly nowMs?: () => number;
  readonly activeIntervalMs?: number;
  readonly backoffIntervalMs?: number;
  readonly noChangeThreshold?: number;
  readonly taskStaggerMs?: number;
  readonly taskTimeoutMs?: number;
  readonly stalledWithStopButtonMs?: number;
  readonly stalledFrozenMs?: number;
  readonly refreshCooldownMs?: number;
  readonly onStateChanged?: (event: {
    projectId: string;
    waveId?: string;
    reason: string;
    unacknowledgedEventCount: number;
  }) => void;
}

export const DEFAULT_ACTIVE_POLL_INTERVAL_MS = 15_000;
export const DEFAULT_BACKOFF_POLL_INTERVAL_MS = 30_000;
export const DEFAULT_NO_CHANGE_BACKOFF_THRESHOLD = 4;
export const DEFAULT_TASK_STAGGER_MS = 200;
export const DEFAULT_TASK_TIMEOUT_MS = 10_000;
export const DEFAULT_STALLED_WITH_STOP_MS = 540_000; // 9 minutes
export const DEFAULT_STALLED_FROZEN_MS = 180_000; // 3 minutes
export const DEFAULT_REFRESH_COOLDOWN_MS = 6_000;

export const SCHEDULABLE_STATUSES: ReadonlySet<BranchTaskStatus> = new Set([
  'running',
  'needs_approval',
  'needs_human_auth',
  'prefilled',
]);

export const ATTENTION_STATUSES: ReadonlySet<BranchTaskStatus> = new Set([
  'needs_approval',
  'needs_human_auth',
  'ready_for_verify',
  'failed',
  'needs_human_review',
]);

export interface TaskRuntimeTracker {
  boundTabId?: string;
  firstObservedAtMs: number;
  lastProgressAtMs: number;
  lastDigest?: string;
  lastStatus?: BranchTaskStatus;
  approvalRound: number;
  lastCommit?: string;
  stalled: boolean;
  stalledSince: string | null;
  pausedByHuman: boolean;
  tabDetached: boolean;
  lastError: string | null;
}

export function ensureTaskRuntimeTracker(
  taskRuntime: Map<string, TaskRuntimeTracker>,
  task: BranchTaskCard,
  nowMs: () => number,
): TaskRuntimeTracker {
  const existing = taskRuntime.get(task.id);
  const currentTabId = task.cloudBinding?.tabId;
  if (existing) {
    if (existing.tabDetached && currentTabId && currentTabId !== existing.boundTabId) {
      existing.tabDetached = false;
      existing.pausedByHuman = false;
      existing.lastError = null;
      existing.stalled = false;
      existing.stalledSince = null;
      existing.boundTabId = currentTabId;
      existing.lastProgressAtMs = nowMs();
    } else if (currentTabId && !existing.boundTabId) {
      existing.boundTabId = currentTabId;
    }
    return existing;
  }
  const now = nowMs();
  const created: TaskRuntimeTracker = {
    boundTabId: currentTabId,
    firstObservedAtMs: now,
    lastProgressAtMs: now,
    lastStatus: task.status,
    approvalRound: 0,
    lastCommit: task.gitState?.latestCommit,
    stalled: false,
    stalledSince: null,
    pausedByHuman: false,
    tabDetached: false,
    lastError: null,
  };
  taskRuntime.set(task.id, created);
  return created;
}

export function getTaskRuntimeMeta(
  taskRuntime: Map<string, TaskRuntimeTracker>,
  taskId: string,
): BranchTaskRuntimeMeta {
  const tracker = taskRuntime.get(taskId);
  if (!tracker) {
    return {
      stalled: false,
      stalledSince: null,
      pausedByHuman: false,
      tabDetached: false,
      lastError: null,
    };
  }
  return {
    stalled: tracker.stalled,
    stalledSince: tracker.stalledSince,
    pausedByHuman: tracker.pausedByHuman,
    tabDetached: tracker.tabDetached,
    lastError: tracker.lastError,
  };
}

export function countProjectAttention(
  repo: Pick<BranchOrchestrationRepository, 'listActiveWaves' | 'listTasksByWave'>,
  taskRuntime: Map<string, TaskRuntimeTracker>,
  projectId: string,
): number {
  const waves = repo.listActiveWaves().filter((w) => w.projectId === projectId);
  let count = 0;
  for (const wave of waves) {
    for (const task of repo.listTasksByWave(wave.id)) {
      const meta = getTaskRuntimeMeta(taskRuntime, task.id);
      if (ATTENTION_STATUSES.has(task.status) || meta.stalled) {
        count += 1;
      }
    }
  }
  return count;
}

export function recordSchedulerActionableEvent(options: {
  emittedFingerprints: Set<string>;
  eventsByProject: Map<string, ActionableEvent[]>;
  nowMs: () => number;
  wave: OrchestrationWave;
  task: BranchTaskCard;
  kind: ActionableEventKind;
  fingerprintKey: string;
  message: string;
}): boolean {
  const { emittedFingerprints, eventsByProject, nowMs, wave, task, kind, fingerprintKey, message } =
    options;
  const fingerprint = `${task.id}:${kind}:${fingerprintKey}`;
  if (emittedFingerprints.has(fingerprint)) return false;
  emittedFingerprints.add(fingerprint);
  if (emittedFingerprints.size > 2_000) {
    const oldest = emittedFingerprints.values().next().value;
    if (oldest !== undefined) emittedFingerprints.delete(oldest);
  }
  const list = eventsByProject.get(wave.projectId) ?? [];
  list.push({
    id: randomUUID(),
    fingerprint,
    kind,
    projectId: wave.projectId,
    waveId: wave.id,
    taskId: task.id,
    branchName: task.branchName,
    title: task.title,
    message,
    createdAt: new Date(nowMs()).toISOString(),
  });
  if (list.length > 100) list.splice(0, list.length - 100);
  eventsByProject.set(wave.projectId, list);
  return true;
}

export function buildActiveWaveSummary(options: {
  repo: Pick<BranchOrchestrationRepository, 'listActiveWaves' | 'listTasksByWave'>;
  taskRuntime: Map<string, TaskRuntimeTracker>;
  projectId: string;
  autoScheduled: boolean;
  nextPollInSec: number | null;
}): ActiveBranchWaveSummaryResponse {
  const { repo, taskRuntime, projectId, autoScheduled, nextPollInSec } = options;
  const waves = repo.listActiveWaves().filter((w) => w.projectId === projectId);
  const tasksByTabId: Record<string, ActiveWaveTaskSummary> = {};
  let totalAttention = 0;

  const waveSummaries: ActiveWaveSummary[] = waves.map((wave) => {
    const tasks = repo.listTasksByWave(wave.id);
    let waveAttention = 0;
    const taskSummaries: ActiveWaveTaskSummary[] = tasks.map((task) => {
      const meta = getTaskRuntimeMeta(taskRuntime, task.id);
      const needsAttention = ATTENTION_STATUSES.has(task.status) || meta.stalled;
      if (needsAttention) {
        waveAttention += 1;
        totalAttention += 1;
      }
      const summary: ActiveWaveTaskSummary = {
        ...(retryablePrefillTab(task) &&
        !meta.pausedByHuman &&
        !meta.tabDetached &&
        ['planning', 'active'].includes(wave.status)
          ? { retryPrefillVersion: task.updatedAt }
          : {}),
        taskId: task.id,
        waveId: wave.id,
        title: task.title,
        branchName: task.branchName,
        executor: task.executor,
        status: task.status,
        ...(task.cloudBinding?.tabId ? { tabId: task.cloudBinding.tabId } : {}),
        ...(task.cloudBinding?.sessionUrl ? { sessionUrl: task.cloudBinding.sessionUrl } : {}),
        ...(task.gitState?.latestCommit ? { commitSha: task.gitState.latestCommit } : {}),
        turnCount: task.cloudBinding?.turnCount ?? 0,
        maxTurns: task.cloudBinding?.maxTurns ?? 3,
        pendingApproval: task.pendingApproval ?? null,
        stalled: meta.stalled,
        stalledSince: meta.stalledSince ?? null,
        pausedByHuman: meta.pausedByHuman,
        tabDetached: meta.tabDetached,
        lastError: meta.lastError ?? null,
        needsAttention,
      };
      if (task.cloudBinding?.tabId) {
        tasksByTabId[task.cloudBinding.tabId] = summary;
      }
      return summary;
    });

    return {
      waveId: wave.id,
      projectId: wave.projectId,
      title: wave.title,
      parentBranch: wave.parentBranch,
      status: wave.status,
      autoScheduled,
      nextPollInSec,
      unacknowledgedEventCount: waveAttention,
      tasks: taskSummaries,
    };
  });

  return {
    projectId,
    autoScheduled,
    nextPollInSec,
    unacknowledgedEventCount: totalAttention,
    waves: waveSummaries,
    tasksByTabId,
  };
}

export function listSchedulableWavesForScheduler(options: {
  repo: Pick<BranchOrchestrationRepository, 'listActiveWaves' | 'listTasksByWave'>;
  taskRuntime: Map<string, TaskRuntimeTracker>;
  nowMs: () => number;
  filterProjectId?: string;
}): Array<{ wave: OrchestrationWave; tasks: BranchTaskCard[] }> {
  const { repo, taskRuntime, nowMs, filterProjectId } = options;
  const waves = repo.listActiveWaves();
  const out: Array<{ wave: OrchestrationWave; tasks: BranchTaskCard[] }> = [];
  for (const wave of waves) {
    if (filterProjectId && wave.projectId !== filterProjectId) continue;
    const tasks = repo.listTasksByWave(wave.id).filter((task) => {
      if (task.executor !== 'cloud-web') return false;
      if (!task.cloudBinding?.tabId) return false;
      if (!SCHEDULABLE_STATUSES.has(task.status)) return false;
      const tracker = ensureTaskRuntimeTracker(taskRuntime, task, nowMs);
      return !tracker.tabDetached;
    });
    if (tasks.length > 0) {
      out.push({ wave, tasks });
    }
  }
  return out;
}
