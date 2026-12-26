/**
 * @file 实现并行分支编排工作台的独立后台任务调度器（BranchWaveScheduler）与有效事件门控。
 * @implementation 按 15s->30s 分层动态退避自动轮询活跃云端任务，隔离高负载验证/合并并跳过后台 git fetch；冷启动首测起算分场景 stalled（9m/3m），区分人工接管暂停与标签失联自愈，4 类指纹去重发射 ActionableEvent 并仅在状态变更时通知瞬态 SSE。
 * @updated 2026-12-26T01:24:00-06:00
 */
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
  CloudTaskPollResult,
  OrchestrationWave,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import type { BranchOrchestrationService } from '../service.js';

export const DEFAULT_ACTIVE_POLL_INTERVAL_MS = 15_000;
export const DEFAULT_BACKOFF_POLL_INTERVAL_MS = 30_000;
export const DEFAULT_NO_CHANGE_BACKOFF_THRESHOLD = 4;
export const DEFAULT_TASK_STAGGER_MS = 200;
export const DEFAULT_TASK_TIMEOUT_MS = 10_000;
export const DEFAULT_STALLED_WITH_STOP_MS = 540_000; // 9 minutes
export const DEFAULT_STALLED_FROZEN_MS = 180_000; // 3 minutes
export const DEFAULT_REFRESH_COOLDOWN_MS = 6_000;

const SCHEDULABLE_STATUSES: ReadonlySet<BranchTaskStatus> = new Set([
  'running',
  'needs_approval',
  'needs_human_auth',
  'prefilled',
]);

const ATTENTION_STATUSES: ReadonlySet<BranchTaskStatus> = new Set([
  'needs_approval',
  'needs_human_auth',
  'ready_for_verify',
  'failed',
  'needs_human_review',
]);

interface TaskRuntimeTracker {
  boundTabId?: string;
  firstObservedAtMs: number;
  lastProgressAtMs: number;
  lastDigest?: string;
  lastStatus?: BranchTaskStatus;
  lastCommit?: string;
  stalled: boolean;
  stalledSince: string | null;
  pausedByHuman: boolean;
  tabDetached: boolean;
  lastError: string | null;
}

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

export function createBranchWaveScheduler(options: BranchWaveSchedulerOptions) {
  const enabled = options.enabled ?? process.env.ATELIER_BRANCH_WAVE_SCHEDULER !== '0';
  const nowMs = options.nowMs ?? (() => Date.now());
  const activeIntervalMs = options.activeIntervalMs ?? DEFAULT_ACTIVE_POLL_INTERVAL_MS;
  const backoffIntervalMs = options.backoffIntervalMs ?? DEFAULT_BACKOFF_POLL_INTERVAL_MS;
  const noChangeThreshold = options.noChangeThreshold ?? DEFAULT_NO_CHANGE_BACKOFF_THRESHOLD;
  const taskStaggerMs = options.taskStaggerMs ?? DEFAULT_TASK_STAGGER_MS;
  const taskTimeoutMs = options.taskTimeoutMs ?? DEFAULT_TASK_TIMEOUT_MS;
  const stalledWithStopButtonMs = options.stalledWithStopButtonMs ?? DEFAULT_STALLED_WITH_STOP_MS;
  const stalledFrozenMs = options.stalledFrozenMs ?? DEFAULT_STALLED_FROZEN_MS;
  const refreshCooldownMs = options.refreshCooldownMs ?? DEFAULT_REFRESH_COOLDOWN_MS;

  const taskRuntime = new Map<string, TaskRuntimeTracker>();
  const emittedFingerprints = new Set<string>();
  const eventsByProject = new Map<string, ActionableEvent[]>();
  const heavyOpsByProject = new Map<string, number>();
  const noChangeRoundsByProject = new Map<string, number>();
  const lastManualRefreshByProject = new Map<string, number>();
  const inFlightWaves = new Set<string>();

  let timer: ReturnType<typeof setTimeout> | null = null;
  let nextPollAtMs: number | null = null;
  let started = false;
  let stopped = false;
  let activeTickPromise: Promise<void> | null = null;
  let activeAbort: AbortController | null = null;

  function ensureTracker(task: BranchTaskCard): TaskRuntimeTracker {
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

  function getRuntimeMeta(taskId: string): BranchTaskRuntimeMeta {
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

  function countAttention(projectId: string): number {
    const waves = options.repo.listActiveWaves().filter((w) => w.projectId === projectId);
    let count = 0;
    for (const wave of waves) {
      for (const task of options.repo.listTasksByWave(wave.id)) {
        const meta = getRuntimeMeta(task.id);
        if (ATTENTION_STATUSES.has(task.status) || meta.stalled) {
          count += 1;
        }
      }
    }
    return count;
  }

  function emitChanged(projectId: string, waveId: string | undefined, reason: string): void {
    options.onStateChanged?.({
      projectId,
      waveId,
      reason,
      unacknowledgedEventCount: countAttention(projectId),
    });
  }

  function recordActionableEvent(
    wave: OrchestrationWave,
    task: BranchTaskCard,
    kind: ActionableEventKind,
    fingerprintKey: string,
    message: string,
  ): boolean {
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

  function listSchedulableWaves(
    filterProjectId?: string,
  ): Array<{ wave: OrchestrationWave; tasks: BranchTaskCard[] }> {
    const waves = options.repo.listActiveWaves();
    const out: Array<{ wave: OrchestrationWave; tasks: BranchTaskCard[] }> = [];
    for (const wave of waves) {
      if (filterProjectId && wave.projectId !== filterProjectId) continue;
      const tasks = options.repo.listTasksByWave(wave.id).filter((task) => {
        if (task.executor !== 'cloud-web') return false;
        if (!task.cloudBinding?.tabId) return false;
        if (!SCHEDULABLE_STATUSES.has(task.status)) return false;
        const tracker = ensureTracker(task);
        return !tracker.tabDetached;
      });
      if (tasks.length > 0) {
        out.push({ wave, tasks });
      }
    }
    return out;
  }

  function getCurrentIntervalMs(projectId?: string): number {
    if (projectId) {
      if ((heavyOpsByProject.get(projectId) ?? 0) > 0) return backoffIntervalMs;
      if ((noChangeRoundsByProject.get(projectId) ?? 0) >= noChangeThreshold) {
        return backoffIntervalMs;
      }
      return activeIntervalMs;
    }
    const targets = listSchedulableWaves();
    if (targets.length === 0) return backoffIntervalMs;
    const projectIds = new Set(targets.map((t) => t.wave.projectId));
    let minInterval = backoffIntervalMs;
    for (const pid of projectIds) {
      minInterval = Math.min(minInterval, getCurrentIntervalMs(pid));
    }
    return minInterval;
  }

  function clearTimer(): void {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    nextPollAtMs = null;
  }

  function scheduleNextTick(): void {
    clearTimer();
    if (!enabled || !started || stopped) return;
    if (listSchedulableWaves().length === 0) return;
    const delay = getCurrentIntervalMs();
    nextPollAtMs = nowMs() + delay;
    timer = setTimeout(() => {
      timer = null;
      nextPollAtMs = null;
      void runOnce().finally(() => {
        if (started && !stopped && enabled) {
          scheduleNextTick();
        }
      });
    }, delay);
    if (typeof timer.unref === 'function') timer.unref();
  }

  function processPollResult(
    wave: OrchestrationWave,
    task: BranchTaskCard,
    result: CloudTaskPollResult,
  ): boolean {
    const tracker = ensureTracker(task);
    const now = nowMs();
    let changed = false;

    if (result.pollErrorKind === 'human_controlled') {
      if (!tracker.pausedByHuman || tracker.lastError !== null || tracker.stalled) {
        changed = true;
      }
      tracker.pausedByHuman = true;
      tracker.lastError = null;
      tracker.stalled = false;
      tracker.stalledSince = null;
      tracker.lastProgressAtMs = now;
      return changed;
    }

    if (result.pollErrorKind === 'tab_detached') {
      if (!tracker.tabDetached) changed = true;
      tracker.tabDetached = true;
      tracker.pausedByHuman = false;
      tracker.stalled = false;
      tracker.stalledSince = null;
      tracker.lastError = result.message;
      return changed;
    }

    if (result.pollErrorKind === 'transient') {
      if (tracker.lastError !== result.message) {
        tracker.lastError = result.message;
        changed = true;
      }
      return changed;
    }

    // Successful poll clears human-pause and transient error
    if (tracker.pausedByHuman) {
      tracker.pausedByHuman = false;
      tracker.lastProgressAtMs = now;
      changed = true;
    }
    if (tracker.lastError !== null) {
      tracker.lastError = null;
      changed = true;
    }

    const statusChanged =
      result.previousStatus !== result.status || tracker.lastStatus !== result.status;
    const digestChanged = Boolean(result.digest && result.digest !== tracker.lastDigest);
    const commitChanged = Boolean(result.newCommit && result.newCommit !== tracker.lastCommit);

    if (statusChanged || digestChanged || commitChanged) {
      tracker.lastProgressAtMs = now;
      if (tracker.stalled) {
        tracker.stalled = false;
        tracker.stalledSince = null;
        changed = true;
      }
      if (statusChanged || commitChanged) {
        changed = true;
      }
    }

    if (result.digest) tracker.lastDigest = result.digest;
    if (result.newCommit) tracker.lastCommit = result.newCommit;
    tracker.lastStatus = result.status;

    // Actionable event gate (4 classes, running progress is silently absorbed)
    if (result.status === 'needs_approval' && result.pendingApproval) {
      if (
        recordActionableEvent(
          wave,
          task,
          'needs_approval',
          result.pendingApproval.id,
          result.pendingApproval.summary || result.message,
        )
      ) {
        changed = true;
      }
      return changed;
    }

    if (result.status === 'needs_human_auth') {
      const hostKey = result.authHost || 'auth-wall';
      if (recordActionableEvent(wave, task, 'needs_human_auth', hostKey, result.message)) {
        changed = true;
      }
      return changed;
    }

    if (result.status === 'ready_for_verify') {
      const commitKey =
        result.newCommit || task.gitState?.latestCommit || result.digest || 'settled';
      if (recordActionableEvent(wave, task, 'ready_for_verify', commitKey, result.message)) {
        changed = true;
      }
      return changed;
    }

    if (result.status === 'failed' || result.status === 'needs_human_review') {
      const key = result.digest || result.message.slice(0, 64);
      if (recordActionableEvent(wave, task, result.status, key, result.message)) {
        changed = true;
      }
      return changed;
    }

    // Stalled detection for running tasks only (never prefilled)
    if (result.status === 'running') {
      const silentMs = Math.max(0, now - tracker.lastProgressAtMs);
      const isFrozen = result.stopButtonPresent === false && result.inputEditable === false;
      const threshold = isFrozen ? stalledFrozenMs : stalledWithStopButtonMs;
      if (silentMs >= threshold) {
        if (!tracker.stalled) {
          tracker.stalled = true;
          tracker.stalledSince = new Date(now).toISOString();
          changed = true;
          recordActionableEvent(
            wave,
            task,
            'stalled',
            `${tracker.lastDigest ?? 'none'}:${isFrozen ? 'frozen' : 'generating'}`,
            isFrozen
              ? `任务已冻结超过 ${Math.round(stalledFrozenMs / 60_000)} 分钟，建议人工检查标签页。`
              : `任务长思考无输出变化超过 ${Math.round(stalledWithStopButtonMs / 60_000)} 分钟，建议检查云端会话。`,
          );
        }
      }
    }

    return changed;
  }

  async function pollWave(
    wave: OrchestrationWave,
    tasks: BranchTaskCard[],
    signal: AbortSignal,
  ): Promise<boolean> {
    if (inFlightWaves.has(wave.id)) return false;
    inFlightWaves.add(wave.id);
    try {
      const isHeavy = (heavyOpsByProject.get(wave.projectId) ?? 0) > 0;
      const response = await options.service.pollCloudTasks(
        wave.projectId,
        wave.id,
        {
          taskIds: tasks.map((t) => t.id),
          captureThumbnails: false,
        },
        signal,
        {
          includePrefilled: true,
          skipGitFetch: isHeavy,
          taskStaggerMs,
          taskTimeoutMs,
        },
      );
      const taskById = new Map(response.detail.tasks.map((t) => [t.id, t]));
      let anyChanged = false;
      for (const res of response.results) {
        const latestTask = taskById.get(res.taskId) ?? tasks.find((t) => t.id === res.taskId);
        if (!latestTask) continue;
        if (processPollResult(wave, latestTask, res)) {
          anyChanged = true;
        }
      }
      if (anyChanged) {
        noChangeRoundsByProject.set(wave.projectId, 0);
        emitChanged(wave.projectId, wave.id, 'poll_changed');
      } else {
        noChangeRoundsByProject.set(
          wave.projectId,
          (noChangeRoundsByProject.get(wave.projectId) ?? 0) + 1,
        );
      }
      return anyChanged;
    } finally {
      inFlightWaves.delete(wave.id);
    }
  }

  async function runOnce(filterProjectId?: string, filterWaveId?: string): Promise<void> {
    if (stopped) return;
    if (activeTickPromise) {
      await activeTickPromise;
      return;
    }

    const controller = new AbortController();
    activeAbort = controller;
    const run = (async () => {
      const targets = listSchedulableWaves(filterProjectId).filter(
        ({ wave }) => !filterWaveId || wave.id === filterWaveId,
      );
      if (targets.length === 0) {
        if (!filterProjectId && !filterWaveId) clearTimer();
        return;
      }
      for (const { wave, tasks } of targets) {
        if (controller.signal.aborted || stopped) break;
        try {
          await pollWave(wave, tasks, controller.signal);
        } catch (error) {
          if (controller.signal.aborted || stopped) break;
          console.warn(
            `[branch-orchestration-scheduler] pollWave failed for wave ${wave.id}:`,
            error,
          );
        }
      }
    })();

    activeTickPromise = run;
    try {
      await run;
    } finally {
      if (activeTickPromise === run) activeTickPromise = null;
      if (activeAbort === controller) activeAbort = null;
      if (started && !stopped && listSchedulableWaves().length === 0) {
        clearTimer();
      }
    }
  }

  function start(): void {
    if (!enabled || stopped) return;
    started = true;
    scheduleNextTick();
  }

  async function stop(): Promise<void> {
    stopped = true;
    started = false;
    clearTimer();
    if (activeAbort) {
      activeAbort.abort(new Error('BranchWaveScheduler stopped'));
      activeAbort = null;
    }
    if (activeTickPromise) {
      try {
        await activeTickPromise;
      } catch {
        /* ignore abort errors during graceful shutdown */
      }
    }
  }

  function notifyActivity(
    projectId: string,
    waveId?: string,
    opts?: { resetBackoff?: boolean; triggerImmediate?: boolean; reason?: string },
  ): void {
    if (opts?.resetBackoff !== false) {
      noChangeRoundsByProject.set(projectId, 0);
    }
    const waves = options.repo.listActiveWaves().filter((w) => w.projectId === projectId);
    for (const wave of waves) {
      if (waveId && wave.id !== waveId) continue;
      for (const task of options.repo.listTasksByWave(wave.id)) {
        if (taskRuntime.has(task.id)) ensureTracker(task);
      }
    }
    if (opts?.reason) {
      emitChanged(projectId, waveId, opts.reason);
    }
    if (started && !stopped && enabled) {
      if (opts?.triggerImmediate) {
        clearTimer();
        void runOnce(projectId, waveId).finally(() => scheduleNextTick());
      } else {
        scheduleNextTick();
      }
    }
  }

  async function pollNow(
    projectId: string,
    waveId?: string,
    opts?: { respectCooldown?: boolean },
  ): Promise<{ refreshed: boolean; cooldownRemainingSec: number }> {
    const now = nowMs();
    if (opts?.respectCooldown) {
      const last = lastManualRefreshByProject.get(projectId) ?? 0;
      const elapsed = now - last;
      if (last > 0 && elapsed < refreshCooldownMs) {
        return {
          refreshed: false,
          cooldownRemainingSec: Math.ceil((refreshCooldownMs - elapsed) / 1000),
        };
      }
    }
    lastManualRefreshByProject.set(projectId, now);
    noChangeRoundsByProject.set(projectId, 0);
    await runOnce(projectId, waveId);
    if (started && !stopped && enabled) scheduleNextTick();
    return { refreshed: true, cooldownRemainingSec: 0 };
  }

  function enterHeavyOperation(projectId: string): void {
    heavyOpsByProject.set(projectId, (heavyOpsByProject.get(projectId) ?? 0) + 1);
    if (started && !stopped && enabled && timer) {
      scheduleNextTick();
    }
  }

  function leaveHeavyOperation(projectId: string): void {
    const next = Math.max(0, (heavyOpsByProject.get(projectId) ?? 0) - 1);
    if (next === 0) heavyOpsByProject.delete(projectId);
    else heavyOpsByProject.set(projectId, next);
    if (started && !stopped && enabled && timer) {
      scheduleNextTick();
    }
  }

  function getActiveSummary(projectId: string): ActiveBranchWaveSummaryResponse {
    const waves = options.repo.listActiveWaves().filter((w) => w.projectId === projectId);
    const hasSchedulable = listSchedulableWaves(projectId).length > 0;
    const autoScheduled = Boolean(enabled && started && !stopped && hasSchedulable && timer);
    const nextPollInSec =
      autoScheduled && nextPollAtMs !== null
        ? Math.max(0, Math.ceil((nextPollAtMs - nowMs()) / 1000))
        : null;

    const tasksByTabId: Record<string, ActiveWaveTaskSummary> = {};
    let totalAttention = 0;

    const waveSummaries: ActiveWaveSummary[] = waves.map((wave) => {
      const tasks = options.repo.listTasksByWave(wave.id);
      let waveAttention = 0;
      const taskSummaries: ActiveWaveTaskSummary[] = tasks.map((task) => {
        const meta = getRuntimeMeta(task.id);
        const needsAttention = ATTENTION_STATUSES.has(task.status) || meta.stalled;
        if (needsAttention) {
          waveAttention += 1;
          totalAttention += 1;
        }
        const summary: ActiveWaveTaskSummary = {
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

  function getActionableEvents(projectId: string): ActionableEvent[] {
    return [...(eventsByProject.get(projectId) ?? [])];
  }

  return {
    start,
    stop,
    runOnce,
    pollNow,
    notifyActivity,
    enterHeavyOperation,
    leaveHeavyOperation,
    getActiveSummary,
    getActionableEvents,
    getRuntimeMeta,
    getCurrentIntervalMs,
    isRunning: () => Boolean(started && !stopped && timer !== null),
  };
}

export type BranchWaveScheduler = ReturnType<typeof createBranchWaveScheduler>;
