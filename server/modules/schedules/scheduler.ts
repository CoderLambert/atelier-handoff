/**
 * @file 驱动定时任务到期调度主循环、统一触发漏斗与生命周期管理。
 * @implementation 维护单定时器加 60 秒漂移自检，所有触发入口统一收口到 trigger()，按 executorKind 委托给 Agent/Script 派发器并监听 run.finished 回写。
 * @updated 2026-12-29T03:58:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import {
  SCHEDULE_MAX_CHAIN_DEPTH,
  SCHEDULE_SCRIPT_CONCURRENCY_CAP,
  type ScheduledTask,
  type ScheduledTaskRun,
  type ScheduleRunTriggerKind,
} from '#shared/schedules.js';
import type { RunEvent } from '#shared/types.js';
import { createAgentTaskDispatcher } from './agent-dispatcher.js';
import {
  advanceTaskAfterOccurrence,
  composeEffectivePrompt,
  computeNextTimerDelayMs,
  emptyScriptRunFields,
  shouldNotifyScheduledRun,
  shouldTriggerScriptCallback,
} from './scheduler-helpers.js';
import { createScriptTaskDispatcher } from './script-dispatcher.js';
import {
  DRIFT_FALLBACK_MS,
  MISFIRE_THRESHOLD_MS,
  SCHEDULE_CONCURRENCY_CAP,
  type DispatchTaskMeta,
  type ScheduleSchedulerOptions,
  type ScheduleTelegramNotification,
  type TriggerScheduleOptions,
  type TriggerScheduleResult,
} from './types.js';

export { shouldNotifyScheduledRun, shouldTriggerScriptCallback };
export type {
  ScheduleSchedulerOptions,
  ScheduleTelegramNotification,
  TriggerScheduleOptions,
  TriggerScheduleResult,
};

export function createScheduleScheduler({
  store,
  createSession,
  createRun,
  sameSessionRunning,
  isShuttingDown,
  onTelegramNotify,
  clock = () => new Date(),
  maxTimerMs = DRIFT_FALLBACK_MS,
}: ScheduleSchedulerOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let runningTick: Promise<void> | undefined;
  let tickAgain = false;
  let started = false;

  function eventSessionId(task: Pick<ScheduledTask, 'targetSessionId' | 'projectId'>) {
    return task.targetSessionId && !store.repos.sessionDeletion.contains(task.targetSessionId)
      ? task.targetSessionId
      : `schedule:${task.projectId}`;
  }

  function emitTaskEvent(
    task: Pick<ScheduledTask, 'id' | 'targetSessionId' | 'projectId'>,
    type: string,
  ) {
    store.event(`schedule-${task.id}`, eventSessionId(task), type, {
      taskId: task.id,
      projectId: task.projectId,
    });
  }

  function clearTimer(): void {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function armTimer(): void {
    clearTimer();
    if (!started || isShuttingDown()) return;
    const next = store.repos.schedules.nextDue();
    const delay = computeNextTimerDelayMs(next?.nextRunAt, clock().getTime(), maxTimerMs);
    timer = setTimeout(() => {
      timer = undefined;
      void tick();
    }, delay);
    timer.unref?.();
  }

  function stillCurrent(task: ScheduledTask): boolean {
    return store.repos.schedules.find(task.id)?.updatedAt === task.updatedAt;
  }

  function assertCurrent(task: ScheduledTask): void {
    if (!stillCurrent(task))
      throw new AppError('SCHEDULE_CONFLICT', '定时任务已更新，请重试。', 409);
  }

  const scriptDispatcher = createScriptTaskDispatcher({
    store,
    clock,
    isStarted: () => started,
    isShuttingDown,
    assertCurrent,
    eventSessionId,
    emitTaskEvent,
    onTelegramNotify,
    trigger: (idOrSlug, options) => trigger(idOrSlug, options),
    requestTick: () => {
      void tick();
    },
  });

  const agentDispatcher = createAgentTaskDispatcher({
    store,
    createSession,
    createRun,
    sameSessionRunning,
    clock,
    assertCurrent,
    eventSessionId,
    emitTaskEvent,
  });

  async function dispatchTask(
    task: ScheduledTask,
    triggerKind: ScheduleRunTriggerKind,
    scheduledFor: string,
    consumeSchedule: boolean,
    meta?: DispatchTaskMeta,
  ): Promise<ScheduledTaskRun> {
    if (triggerKind === 'scheduled' || triggerKind === 'misfire') {
      const existing = store.repos.schedules.findRunByIdempotency(
        task.id,
        triggerKind,
        scheduledFor,
      );
      if (existing) return existing;
    }

    if (task.executorKind === 'script') {
      return scriptDispatcher.dispatchScriptTask(
        task,
        triggerKind,
        scheduledFor,
        consumeSchedule,
        meta,
      );
    }

    return agentDispatcher.dispatchAgentTask(
      task,
      triggerKind,
      scheduledFor,
      consumeSchedule,
      meta,
    );
  }

  async function processDueTasks(): Promise<void> {
    if (isShuttingDown()) return;
    const nowDate = clock();
    const nowIso = nowDate.toISOString();
    const due = store.repos.schedules.listDue(nowIso);
    for (const task of due) {
      if (isShuttingDown()) break;
      if (!task.nextRunAt || !stillCurrent(task)) continue;
      const dueMs = new Date(task.nextRunAt).getTime();
      const isMisfire = nowDate.getTime() - dueMs > MISFIRE_THRESHOLD_MS;

      if (isMisfire && task.misfirePolicy === 'skip') {
        const nextRunAt = task.nextRunAt;
        const record: ScheduledTaskRun = {
          id: randomUUID(),
          taskId: task.id,
          triggerKind: 'misfire',
          scheduledFor: nextRunAt,
          targetSessionId: task.targetSessionId,
          runId: null,
          promptSnapshot: task.prompt,
          status: 'skipped',
          skipReason: 'misfired',
          error: null,
          ...emptyScriptRunFields(),
          idempotencyKey: null,
          triggerSource: 'misfire',
          chainDepth: 0,
          createdAt: nowIso,
          finishedAt: nowIso,
        };
        store.transaction(() => {
          if (!store.repos.schedules.findRunByIdempotency(task.id, 'misfire', nextRunAt)) {
            store.repos.schedules.insertRun(record);
          }
          store.repos.schedules.update(advanceTaskAfterOccurrence(task, nowDate, false));
        });
        emitTaskEvent(task, 'schedule.updated');
        continue;
      }

      if (task.executorKind === 'script') {
        if (scriptDispatcher.activeCount() >= SCHEDULE_SCRIPT_CONCURRENCY_CAP) {
          continue;
        }
      } else if (store.repos.runs.listActive().length >= SCHEDULE_CONCURRENCY_CAP) {
        continue;
      }

      try {
        await dispatchTask(task, isMisfire ? 'misfire' : 'scheduled', task.nextRunAt, true);
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== 'SCHEDULE_CONFLICT') throw error;
      }
    }
  }

  async function tick(): Promise<void> {
    if (isShuttingDown()) return;
    if (runningTick) {
      tickAgain = true;
      return runningTick;
    }
    runningTick = (async () => {
      do {
        tickAgain = false;
        await processDueTasks();
      } while (tickAgain && !isShuttingDown());
    })()
      .catch((error) => {
        console.error('定时任务调度检查失败：', error);
      })
      .finally(() => {
        runningTick = undefined;
        armTimer();
      });
    return runningTick;
  }

  async function trigger(
    idOrSlug: string,
    options: TriggerScheduleOptions,
  ): Promise<TriggerScheduleResult> {
    if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
    const task = store.repos.schedules.findByIdOrSlug(idOrSlug, options.projectId);
    if (!task) throw new AppError('NOT_FOUND', '定时任务不存在。', 404);

    if (task.status === 'paused' && !options.allowPaused) {
      throw new AppError('SCHEDULE_PAUSED', '该任务当前已暂停，请先恢复后再触发。', 409);
    }
    if (task.status === 'ended' && !options.allowPaused) {
      throw new AppError('SCHEDULE_ENDED', '该一次性任务已结束，请重新配置或手动试跑。', 409);
    }

    const chainDepth = options.chainDepth ?? 0;
    if (chainDepth > SCHEDULE_MAX_CHAIN_DEPTH) {
      throw new AppError(
        'SCHEDULE_CHAIN_DEPTH_EXCEEDED',
        `任务触发链路深度超过上限（最多 ${SCHEDULE_MAX_CHAIN_DEPTH} 层），已自动拦截。`,
        400,
      );
    }
    if (options.visitedTaskIds?.includes(task.id)) {
      throw new AppError(
        'SCHEDULE_CYCLE_DETECTED',
        '检测到任务自触发或循环触发，已自动拦截。',
        400,
      );
    }

    const idempotencyKey = options.idempotencyKey?.trim() || undefined;
    if (idempotencyKey) {
      const existing = store.repos.schedules.findRunByKey(task.id, idempotencyKey);
      if (existing) return { run: existing, deduplicated: true };
    }

    const nowIso = clock().toISOString();
    const concurrencyReached =
      task.executorKind === 'script'
        ? scriptDispatcher.activeCount() >= SCHEDULE_SCRIPT_CONCURRENCY_CAP
        : store.repos.runs.listActive().length >= SCHEDULE_CONCURRENCY_CAP;

    if (options.triggerKind !== 'manual' && concurrencyReached && task.overlapPolicy === 'skip') {
      const skipped: ScheduledTaskRun = {
        id: randomUUID(),
        taskId: task.id,
        triggerKind: options.triggerKind,
        scheduledFor: nowIso,
        targetSessionId: task.targetSessionId,
        runId: null,
        promptSnapshot:
          task.executorKind === 'script'
            ? task.prompt
            : composeEffectivePrompt(task.prompt, options.input),
        status: 'skipped',
        skipReason: 'concurrency_cap',
        error: null,
        ...emptyScriptRunFields(),
        idempotencyKey: idempotencyKey ?? null,
        triggerSource: options.triggerSource ?? options.triggerKind,
        chainDepth,
        createdAt: nowIso,
        finishedAt: nowIso,
      };
      store.repos.schedules.insertRun(skipped);
      emitTaskEvent(task, 'schedule.run.updated');
      return { run: skipped, deduplicated: false };
    }

    const record = await dispatchTask(task, options.triggerKind, nowIso, false, {
      input: options.input,
      idempotencyKey,
      triggerSource: options.triggerSource ?? options.triggerKind,
      chainDepth,
      visitedTaskIds: options.visitedTaskIds,
    });
    armTimer();
    return { run: record, deduplicated: false };
  }

  async function runNow(
    idOrSlug: string,
    options?: Pick<
      TriggerScheduleOptions,
      'input' | 'idempotencyKey' | 'allowPaused' | 'triggerSource'
    >,
  ): Promise<ScheduledTaskRun> {
    const result = await trigger(idOrSlug, {
      triggerKind: 'manual',
      allowPaused: options?.allowPaused ?? true,
      input: options?.input,
      idempotencyKey: options?.idempotencyKey,
      triggerSource: options?.triggerSource ?? 'manual',
    });
    return result.run;
  }

  const onRunEvent = (event: RunEvent) => {
    if (event.type !== 'run.finished') return;
    const record = store.repos.schedules.findRunByRunId(event.runId);
    if (record && record.status === 'dispatched') {
      agentDispatcher.finalizeRunRecord(record, event.runId);
    }
    if (started && !isShuttingDown()) void tick();
  };

  function start(): void {
    if (started) return;
    started = true;
    scriptDispatcher.resetStopSignal();
    store.events.on('event', onRunEvent);
    void tick();
  }

  async function stop(): Promise<void> {
    started = false;
    clearTimer();
    scriptDispatcher.abortScripts();
    store.events.off('event', onRunEvent);
    await runningTick;
    await scriptDispatcher.drainScripts();
  }

  return {
    start,
    stop,
    tick,
    drainScripts: scriptDispatcher.drainScripts,
    getLiveRunOutput: scriptDispatcher.getLiveRunOutput,
    reschedule: armTimer,
    wakeFromSuspend: () => {
      if (started && !isShuttingDown()) void tick();
    },
    trigger,
    runNow,
  };
}

export type ScheduleScheduler = ReturnType<typeof createScheduleScheduler>;
