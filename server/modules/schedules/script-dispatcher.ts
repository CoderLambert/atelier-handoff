/**
 * @file 管理定时脚本任务的执行派发、并发追踪、输出哈希变更检测与 Telegram/链式回调联动。
 * @implementation 维护活跃脚本任务集合与停止信号控制器，调用 ScriptRunner 执行宿主脚本并在完成后更新运行记录、连续失败熔断及下游触发。
 * @updated 2026-12-29T03:58:00-08:00
 */
import { randomUUID } from 'node:crypto';
import {
  SCHEDULE_CONSECUTIVE_FAILURE_LIMIT,
  type ScheduledTask,
  type ScheduledTaskRun,
  type ScheduleRunTriggerKind,
} from '#shared/schedules.js';
import {
  createScriptLiveOutputTracker,
  type ActiveScriptLiveOutput,
} from './live-output-buffer.js';
import { nextScheduleRevision } from './revision.js';
import {
  advanceTaskAfterOccurrence,
  buildScriptCallbackInput,
  emptyScriptRunFields,
  shouldNotifyScheduledRun,
  shouldTriggerScriptCallback,
} from './scheduler-helpers.js';
import { computeScriptOutputHash, runScheduledScript } from './script-runner.js';
import type {
  DispatchTaskMeta,
  SchedulerStore,
  ScheduleTelegramNotification,
  TriggerScheduleOptions,
  TriggerScheduleResult,
} from './types.js';

export interface ScriptDispatcherDeps {
  store: SchedulerStore;
  clock: () => Date;
  isStarted: () => boolean;
  isShuttingDown: () => boolean;
  assertCurrent: (task: ScheduledTask) => void;
  eventSessionId: (task: Pick<ScheduledTask, 'targetSessionId' | 'projectId'>) => string;
  emitTaskEvent: (
    task: Pick<ScheduledTask, 'id' | 'targetSessionId' | 'projectId'>,
    type: string,
  ) => void;
  onTelegramNotify?: (notification: ScheduleTelegramNotification) => Promise<void> | void;
  trigger: (idOrSlug: string, options: TriggerScheduleOptions) => Promise<TriggerScheduleResult>;
  requestTick: () => void;
}

export function createScriptTaskDispatcher(deps: ScriptDispatcherDeps) {
  const activeScriptTasks = new Set<string>();
  const pendingScriptRuns = new Set<Promise<void>>();
  const liveOutputTracker = createScriptLiveOutputTracker((event) => {
    deps.store.events.emit('ephemeral', event);
  });
  let scriptStopController = new AbortController();

  async function dispatchScriptTask(
    task: ScheduledTask,
    triggerKind: ScheduleRunTriggerKind,
    scheduledFor: string,
    consumeSchedule: boolean,
    meta?: DispatchTaskMeta,
  ): Promise<ScheduledTaskRun> {
    const nowDate = deps.clock();
    const nowIso = nowDate.toISOString();
    const chainDepth = meta?.chainDepth ?? 0;
    const triggerSource = meta?.triggerSource ?? triggerKind;
    const externalKey = meta?.idempotencyKey ?? null;

    if (
      activeScriptTasks.has(task.id) &&
      task.overlapPolicy === 'skip' &&
      triggerKind !== 'manual'
    ) {
      const record: ScheduledTaskRun = {
        id: randomUUID(),
        taskId: task.id,
        triggerKind,
        scheduledFor,
        targetSessionId: null,
        runId: null,
        promptSnapshot: task.prompt,
        status: 'skipped',
        skipReason: 'script_busy',
        error: null,
        ...emptyScriptRunFields(),
        idempotencyKey: externalKey,
        triggerSource,
        chainDepth,
        createdAt: nowIso,
        finishedAt: nowIso,
      };
      deps.store.transaction(() => {
        deps.assertCurrent(task);
        deps.store.repos.schedules.insertRun(record);
        if (consumeSchedule) {
          deps.store.repos.schedules.update(advanceTaskAfterOccurrence(task, nowDate, false));
        }
      });
      deps.emitTaskEvent(task, 'schedule.run.updated');
      return record;
    }

    const project = deps.store.get('projects', task.projectId);
    const runRecordId = randomUUID();
    const initialRecord: ScheduledTaskRun = {
      id: runRecordId,
      taskId: task.id,
      triggerKind,
      scheduledFor,
      targetSessionId: null,
      runId: null,
      promptSnapshot: task.prompt,
      status: 'dispatched',
      skipReason: null,
      error: null,
      ...emptyScriptRunFields(),
      idempotencyKey: externalKey,
      triggerSource,
      chainDepth,
      createdAt: nowIso,
      finishedAt: null,
    };

    const nextTaskState = consumeSchedule
      ? advanceTaskAfterOccurrence(task, nowDate, true)
      : {
          ...task,
          lastRunAt: nowIso,
          updatedAt: nextScheduleRevision(task.updatedAt, nowDate),
        };

    deps.store.transaction(() => {
      deps.assertCurrent(task);
      deps.store.repos.schedules.insertRun(initialRecord);
      deps.store.repos.schedules.update(nextTaskState);
    });

    deps.emitTaskEvent(nextTaskState, 'schedule.run.updated');
    deps.emitTaskEvent(nextTaskState, 'schedule.updated');

    activeScriptTasks.add(task.id);
    const nextVisited = Array.from(new Set([...(meta?.visitedTaskIds ?? []), task.id]));

    let runPromise!: Promise<void>;
    const liveHandle = liveOutputTracker.start(task.id, runRecordId);
    runPromise = (async () => {
      try {
        const result = await runScheduledScript({
          script: task.prompt,
          projectRoot: project.path,
          scriptCwd: task.scriptCwd,
          envPolicy: task.scriptEnvPolicy,
          timeoutMs: task.timeoutMs,
          input: meta?.input,
          signal: scriptStopController.signal,
          onOutputChunk: liveHandle.push,
        });
        liveHandle.dispose(true);
        const succeeded = result.exitCode === 0 && !result.timedOut && !result.error;
        const outputHash = succeeded ? computeScriptOutputHash(result.stdout) : null;
        const prevHash = succeeded
          ? deps.store.repos.schedules.findLastSuccessfulOutputHash(task.id, runRecordId)
          : null;
        const outputChanged = succeeded ? prevHash === null || prevHash !== outputHash : null;
        const finishedAt = deps.clock();

        const updatedRecord =
          deps.store.repos.schedules.updateRun(runRecordId, {
            status: succeeded ? 'completed' : 'failed',
            error: succeeded ? null : (result.error ?? '脚本执行失败。'),
            exitCode: result.exitCode,
            durationMs: result.durationMs,
            stdout: result.stdout,
            stderr: result.stderr,
            outputTruncated: result.outputTruncated,
            outputHash,
            outputChanged,
            finishedAt: finishedAt.toISOString(),
          }) ?? initialRecord;

        const latestTask = deps.store.repos.schedules.find(task.id);
        if (latestTask) {
          const failures = succeeded ? 0 : latestTask.consecutiveFailures + 1;
          const autoPaused = !succeeded && failures >= SCHEDULE_CONSECUTIVE_FAILURE_LIMIT;
          deps.store.repos.schedules.update({
            ...latestTask,
            consecutiveFailures: failures,
            status: autoPaused ? 'paused' : latestTask.status,
            pauseReason: autoPaused ? 'consecutive_failures' : latestTask.pauseReason,
            updatedAt: nextScheduleRevision(latestTask.updatedAt, finishedAt),
          });

          const combinedOutput = [result.stdout.trim(), result.stderr.trim()]
            .filter(Boolean)
            .join('\n');
          const notify = shouldNotifyScheduledRun(
            latestTask.notifyPolicy,
            succeeded,
            combinedOutput,
            outputChanged,
          );
          const callbackMatched = shouldTriggerScriptCallback(
            latestTask.callbackCondition,
            succeeded,
            combinedOutput,
            outputChanged,
          );
          const summary = (result.error ?? combinedOutput).slice(0, 3500);

          deps.emitTaskEvent(latestTask, 'schedule.updated');
          deps.store.event(
            `schedule-${latestTask.id}`,
            deps.eventSessionId(latestTask),
            'schedule.run.updated',
            {
              taskId: latestTask.id,
              taskTitle: latestTask.title,
              projectId: latestTask.projectId,
              executorKind: 'script',
              runRecordId: updatedRecord.id,
              status: succeeded ? 'completed' : 'failed',
              exitCode: result.exitCode,
              durationMs: result.durationMs,
              outputChanged,
              notify,
              notifyPolicy: latestTask.notifyPolicy,
              notifyTelegram: latestTask.notifyTelegram && (notify || callbackMatched),
              summary,
              error: succeeded ? null : (result.error ?? null),
            },
          );

          const callbackInput = buildScriptCallbackInput(latestTask, {
            succeeded,
            exitCode: result.exitCode,
            durationMs: result.durationMs,
            outputChanged,
            stdout: result.stdout,
            stderr: result.stderr,
            error: result.error,
          });

          if (latestTask.notifyTelegram && (notify || callbackMatched) && deps.onTelegramNotify) {
            try {
              await deps.onTelegramNotify({
                task: latestTask,
                run: updatedRecord,
                summary: callbackInput,
              });
            } catch (telegramErr) {
              console.error('定时脚本 Telegram 通知发送失败：', telegramErr);
            }
          }

          if (latestTask.callbackTaskId && callbackMatched && !deps.isShuttingDown()) {
            try {
              await deps.trigger(latestTask.callbackTaskId, {
                triggerKind: 'script',
                projectId: latestTask.projectId,
                input: callbackInput,
                triggerSource: `task:${latestTask.id}`,
                chainDepth: chainDepth + 1,
                visitedTaskIds: nextVisited,
                allowPaused: false,
              });
            } catch (callbackErr) {
              console.error('定时脚本链式回调触发失败：', callbackErr);
            }
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '脚本执行异常中止。';
        const finishedAt = deps.clock();
        deps.store.repos.schedules.updateRun(runRecordId, {
          status: 'failed',
          error: message,
          finishedAt: finishedAt.toISOString(),
        });
        deps.emitTaskEvent(nextTaskState, 'schedule.run.updated');
      } finally {
        liveHandle.dispose(false);
        activeScriptTasks.delete(task.id);
        pendingScriptRuns.delete(runPromise);
        if (deps.isStarted() && !deps.isShuttingDown()) deps.requestTick();
      }
    })();

    pendingScriptRuns.add(runPromise);
    return initialRecord;
  }

  function resetStopSignal(): void {
    scriptStopController = new AbortController();
  }

  function abortScripts(): void {
    scriptStopController.abort();
  }

  async function drainScripts(): Promise<void> {
    if (pendingScriptRuns.size === 0) return;
    await Promise.allSettled([...pendingScriptRuns]);
  }

  function getLiveRunOutput(taskId: string, runRecordId: string): ActiveScriptLiveOutput | null {
    return liveOutputTracker.getSnapshot(taskId, runRecordId);
  }

  return {
    activeCount: () => activeScriptTasks.size,
    dispatchScriptTask,
    getLiveRunOutput,
    resetStopSignal,
    abortScripts,
    drainScripts,
  };
}
