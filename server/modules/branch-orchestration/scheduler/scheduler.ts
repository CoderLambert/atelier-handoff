/**
 * @file 实现并行分支编排工作台的独立后台任务调度器（BranchWaveScheduler）。
 * @implementation 按 15s->30s 分层动态退避自动轮询活跃云端任务，隔离高负载验证/合并并跳过后台 git fetch；委托 poll-processor 与 summary-events 完成结果判定、卡死检测、去重事件记录与活跃摘要聚合。
 * @updated 2026-12-26T15:35:00+08:00
 */
import type {
  ActionableEvent,
  ActiveBranchWaveSummaryResponse,
  BranchTaskCard,
  BranchTaskRuntimeMeta,
  BranchTaskStatus,
  OrchestrationWave,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import type { BranchOrchestrationService } from '../service.js';
import { processCloudTaskPollResult } from './poll-processor.js';
import {
  buildActiveWaveSummary,
  countProjectAttention,
  ensureTaskRuntimeTracker,
  getTaskRuntimeMeta,
  type TaskRuntimeTracker,
} from './summary-events.js';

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

  const pollProcessorCtx = {
    taskRuntime,
    emittedFingerprints,
    eventsByProject,
    nowMs,
    stalledWithStopButtonMs,
    stalledFrozenMs,
  };

  function getRuntimeMeta(taskId: string): BranchTaskRuntimeMeta {
    return getTaskRuntimeMeta(taskRuntime, taskId);
  }

  function emitChanged(projectId: string, waveId: string | undefined, reason: string): void {
    options.onStateChanged?.({
      projectId,
      waveId,
      reason,
      unacknowledgedEventCount: countProjectAttention(options.repo, taskRuntime, projectId),
    });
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
        const tracker = ensureTaskRuntimeTracker(taskRuntime, task, nowMs);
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
        if (processCloudTaskPollResult(pollProcessorCtx, wave, latestTask, res)) {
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
        if (taskRuntime.has(task.id)) ensureTaskRuntimeTracker(taskRuntime, task, nowMs);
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
    const hasSchedulable = listSchedulableWaves(projectId).length > 0;
    const autoScheduled = Boolean(enabled && started && !stopped && hasSchedulable && timer);
    const nextPollInSec =
      autoScheduled && nextPollAtMs !== null
        ? Math.max(0, Math.ceil((nextPollAtMs - nowMs()) / 1000))
        : null;
    return buildActiveWaveSummary({
      repo: options.repo,
      taskRuntime,
      projectId,
      autoScheduled,
      nextPollInSec,
    });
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
