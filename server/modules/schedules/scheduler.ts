/**
 * @file 驱动定时任务到期触发、统一触发漏斗、脚本子进程执行、变更检测、回调联动与运行结果回写。
 * @implementation 维护单定时器加 60 秒漂移自检，所有触发入口统一收口到 trigger()，按 executorKind 分流至 Agent Runtime 或本地 ScriptRunner，独立管理脚本并发池并支持 on_change 哈希检测与 Telegram/AI 链式回调。
 * @updated 2026-12-02T09:05:00-06:00
 */
import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../../../shared/errors.js';
import {
  SCHEDULE_CONSECUTIVE_FAILURE_LIMIT,
  SCHEDULE_MAX_CHAIN_DEPTH,
  SCHEDULE_SCRIPT_CONCURRENCY_CAP,
  type ScheduleCallbackCondition,
  type ScheduledTask,
  type ScheduledTaskRun,
  type ScheduleNotifyPolicy,
  type ScheduleRunTriggerKind,
} from '../../../shared/schedules.js';
import { activeStatuses, type RunEvent, type Session } from '../../../shared/types.js';
import type { Store } from '../../store.js';
import type { ConsumerScopeStore } from '../runs/consumer-scope.js';
import type { StartRun } from '../runs/create-run.js';
import { nextScheduleRevision } from './revision.js';
import { computeScriptOutputHash, runScheduledScript } from './script-runner.js';
import { isUnavailableScheduleTarget, requireScheduleTarget } from './target.js';
import { computeNextRunAt } from './timing.js';

const MISFIRE_THRESHOLD_MS = 60_000;
const DRIFT_FALLBACK_MS = 60_000;
const MAX_TIMER_DELAY_MS = 2_147_483_647;
// Reserve 1 of the 3 global execution slots for interactive user sessions.
const SCHEDULE_CONCURRENCY_CAP = 2;

export function shouldNotifyScheduledRun(
  policy: ScheduleNotifyPolicy,
  succeeded: boolean,
  assistantText?: string,
  outputChanged?: boolean | null,
): boolean {
  switch (policy) {
    case 'never':
      return false;
    case 'always':
      return true;
    case 'on_error':
      return !succeeded;
    case 'on_attention':
      return !succeeded || /(?:^|\n)ATTENTION:/m.test(assistantText ?? '');
    case 'on_change':
      return !succeeded || outputChanged === true;
  }
}

export function shouldTriggerScriptCallback(
  condition: ScheduleCallbackCondition | null,
  succeeded: boolean,
  combinedOutput: string,
  outputChanged: boolean | null,
): boolean {
  if (!condition) return false;
  switch (condition) {
    case 'always':
      return true;
    case 'on_error':
      return !succeeded;
    case 'on_change':
      return !succeeded || outputChanged === true;
    case 'on_attention':
      return !succeeded || /(?:^|\n)ATTENTION:/m.test(combinedOutput);
  }
}

function deterministicUuid(seed: string): string {
  const bytes = createHash('sha256').update(seed).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function composeEffectivePrompt(basePrompt: string, input?: string): string {
  const trimmed = input?.trim();
  if (!trimmed) return basePrompt;
  return `${basePrompt}\n\n---\n本次触发补充上下文：\n${trimmed}`;
}

function buildScriptCallbackInput(
  task: ScheduledTask,
  result: {
    succeeded: boolean;
    exitCode: number | null;
    durationMs: number;
    outputChanged: boolean | null;
    stdout: string;
    stderr: string;
    error: string | null;
  },
): string {
  const lines = [
    `上游脚本任务「${task.title}」执行${result.succeeded ? '完成' : '失败'}。`,
    `退出码：${result.exitCode ?? 'unknown'}，耗时：${result.durationMs}ms${
      result.outputChanged !== null
        ? `，输出变化：${result.outputChanged ? '是' : '否'}`
        : ''
    }`,
  ];
  if (result.error) lines.push(`错误信息：${result.error}`);
  if (result.stderr.trim()) {
    lines.push('', 'stderr:', result.stderr.trim().slice(0, 2500));
  }
  if (result.stdout.trim()) {
    lines.push('', 'stdout:', result.stdout.trim().slice(0, 3500));
  }
  return lines.join('\n').slice(0, 7500);
}

function emptyScriptRunFields() {
  return {
    exitCode: null,
    durationMs: null,
    stdout: null,
    stderr: null,
    outputTruncated: false,
    outputHash: null,
    outputChanged: null,
  };
}

export interface TriggerScheduleOptions {
  triggerKind: 'manual' | 'agent' | 'webhook' | 'script';
  projectId?: string;
  input?: string;
  idempotencyKey?: string;
  triggerSource?: string;
  allowPaused?: boolean;
  chainDepth?: number;
  visitedTaskIds?: readonly string[];
}

export interface TriggerScheduleResult {
  run: ScheduledTaskRun;
  deduplicated: boolean;
}

export interface ScheduleTelegramNotification {
  task: ScheduledTask;
  run: ScheduledTaskRun;
  summary: string;
}

export interface ScheduleSchedulerOptions {
  store: ConsumerScopeStore & Pick<Store, 'list' | 'transaction' | 'event' | 'events'>;
  createSession(input: {
    projectId: string;
    agentRevisionId?: string;
    title?: string;
    origin?: 'schedule';
  }): Promise<Session>;
  createRun: StartRun;
  sameSessionRunning(sessionId: string): boolean;
  isShuttingDown(): boolean;
  onTelegramNotify?: (notification: ScheduleTelegramNotification) => Promise<void> | void;
  clock?: () => Date;
  maxTimerMs?: number;
}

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
  const activeScriptTasks = new Set<string>();
  const pendingScriptRuns = new Set<Promise<void>>();
  let scriptStopController = new AbortController();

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
    const nowMs = clock().getTime();
    let delay = maxTimerMs;
    if (next?.nextRunAt) {
      const dueMs = new Date(next.nextRunAt).getTime();
      delay = Math.max(0, Math.min(dueMs - nowMs, maxTimerMs, MAX_TIMER_DELAY_MS));
    }
    timer = setTimeout(() => {
      timer = undefined;
      void tick();
    }, delay);
    timer.unref?.();
  }

  function advanceTaskAfterOccurrence(
    task: ScheduledTask,
    nowDate: Date,
    triggered: boolean,
  ): ScheduledTask {
    const nowIso = nowDate.toISOString();
    const updatedAt = nextScheduleRevision(task.updatedAt, nowDate);
    if (task.timing.kind === 'manual') {
      return {
        ...task,
        nextRunAt: null,
        lastRunAt: triggered ? nowIso : task.lastRunAt,
        updatedAt,
      };
    }
    const nextRunAt =
      task.timing.kind === 'once'
        ? null
        : computeNextRunAt(task.timing, task.timeZone, nowDate, {
            lastRunAt: triggered ? nowIso : task.lastRunAt,
          });
    const nextStatus = task.timing.kind === 'once' || !nextRunAt ? 'ended' : task.status;
    return {
      ...task,
      status: nextStatus,
      nextRunAt,
      lastRunAt: triggered ? nowIso : task.lastRunAt,
      updatedAt,
    };
  }

  function stillCurrent(task: ScheduledTask): boolean {
    return store.repos.schedules.find(task.id)?.updatedAt === task.updatedAt;
  }

  function assertCurrent(task: ScheduledTask): void {
    if (!stillCurrent(task))
      throw new AppError('SCHEDULE_CONFLICT', '定时任务已更新，请重试。', 409);
  }

  function requireDispatchSession(task: ScheduledTask, sessionId: string): void {
    try {
      requireScheduleTarget(store, task.projectId, sessionId);
    } catch (error) {
      if (!isUnavailableScheduleTarget(error)) throw error;
      throw new AppError('SCHEDULE_CONFLICT', '目标会话已变化，请重试。', 409);
    }
  }

  async function resolveTargetSession(
    task: ScheduledTask,
    nowDate: Date,
  ): Promise<
    | { sessionId: string; updatedTask: ScheduledTask }
    | { skipReason: 'target_deleted' | 'target_missing' | 'target_archived' }
  > {
    const target = task.targetSessionId;
    const deleted =
      task.targetMode !== 'new' && target !== null && store.repos.sessionDeletion.contains(target);
    if (task.targetMode === 'session') {
      if (deleted || (target === null && task.pauseReason === 'target_deleted')) {
        return { skipReason: 'target_deleted' };
      }
      if (target === null) return { skipReason: 'target_missing' };
    }
    if (task.targetMode !== 'new' && target !== null && !deleted) {
      try {
        requireScheduleTarget(store, task.projectId, target);
        return { sessionId: target, updatedTask: task };
      } catch (error) {
        if (!isUnavailableScheduleTarget(error)) throw error;
        return {
          skipReason:
            error.code === 'SCHEDULE_TARGET_ARCHIVED' ? 'target_archived' : 'target_missing',
        };
      }
    }
    store.get('projects', task.projectId);
    const stamp = new Intl.DateTimeFormat('sv-SE', {
      timeZone: task.timeZone,
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(nowDate);
    const title = task.targetMode === 'new' ? `${task.title} · ${stamp}` : task.title;
    const session = await createSession({
      projectId: task.projectId,
      ...(task.agentRevisionId ? { agentRevisionId: task.agentRevisionId } : {}),
      title,
      origin: 'schedule',
    });
    const updatedTask =
      task.targetMode === 'new_once' ? { ...task, targetSessionId: session.id } : task;
    return { sessionId: session.id, updatedTask };
  }

  async function dispatchScriptTask(
    task: ScheduledTask,
    triggerKind: ScheduleRunTriggerKind,
    scheduledFor: string,
    consumeSchedule: boolean,
    meta?: {
      input?: string;
      idempotencyKey?: string;
      triggerSource?: string;
      chainDepth?: number;
      visitedTaskIds?: readonly string[];
    },
  ): Promise<ScheduledTaskRun> {
    const nowDate = clock();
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
      store.transaction(() => {
        assertCurrent(task);
        store.repos.schedules.insertRun(record);
        if (consumeSchedule) {
          store.repos.schedules.update(advanceTaskAfterOccurrence(task, nowDate, false));
        }
      });
      emitTaskEvent(task, 'schedule.run.updated');
      return record;
    }

    const project = store.get('projects', task.projectId);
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

    store.transaction(() => {
      assertCurrent(task);
      store.repos.schedules.insertRun(initialRecord);
      store.repos.schedules.update(nextTaskState);
    });

    emitTaskEvent(nextTaskState, 'schedule.run.updated');
    emitTaskEvent(nextTaskState, 'schedule.updated');

    activeScriptTasks.add(task.id);
    const nextVisited = Array.from(new Set([...(meta?.visitedTaskIds ?? []), task.id]));

    let runPromise!: Promise<void>;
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
        });
        const succeeded = result.exitCode === 0 && !result.timedOut && !result.error;
        const outputHash = succeeded ? computeScriptOutputHash(result.stdout) : null;
        const prevHash = succeeded
          ? store.repos.schedules.findLastSuccessfulOutputHash(task.id, runRecordId)
          : null;
        const outputChanged = succeeded ? prevHash === null || prevHash !== outputHash : null;
        const finishedAt = clock();

        const updatedRecord =
          store.repos.schedules.updateRun(runRecordId, {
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

        const latestTask = store.repos.schedules.find(task.id);
        if (latestTask) {
          const failures = succeeded ? 0 : latestTask.consecutiveFailures + 1;
          const autoPaused = !succeeded && failures >= SCHEDULE_CONSECUTIVE_FAILURE_LIMIT;
          store.repos.schedules.update({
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

          emitTaskEvent(latestTask, 'schedule.updated');
          store.event(`schedule-${latestTask.id}`, eventSessionId(latestTask), 'schedule.run.updated', {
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
          });

          if (latestTask.notifyTelegram && (notify || callbackMatched) && onTelegramNotify) {
            try {
              await onTelegramNotify({
                task: latestTask,
                run: updatedRecord,
                summary: buildScriptCallbackInput(latestTask, {
                  succeeded,
                  exitCode: result.exitCode,
                  durationMs: result.durationMs,
                  outputChanged,
                  stdout: result.stdout,
                  stderr: result.stderr,
                  error: result.error,
                }),
              });
            } catch (telegramErr) {
              console.error('定时脚本 Telegram 通知发送失败：', telegramErr);
            }
          }

          if (latestTask.callbackTaskId && callbackMatched && !isShuttingDown()) {
            try {
              await trigger(latestTask.callbackTaskId, {
                triggerKind: 'script',
                projectId: latestTask.projectId,
                input: buildScriptCallbackInput(latestTask, {
                  succeeded,
                  exitCode: result.exitCode,
                  durationMs: result.durationMs,
                  outputChanged,
                  stdout: result.stdout,
                  stderr: result.stderr,
                  error: result.error,
                }),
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
        const finishedAt = clock();
        store.repos.schedules.updateRun(runRecordId, {
          status: 'failed',
          error: message,
          finishedAt: finishedAt.toISOString(),
        });
        emitTaskEvent(nextTaskState, 'schedule.run.updated');
      } finally {
        activeScriptTasks.delete(task.id);
        pendingScriptRuns.delete(runPromise);
        if (started && !isShuttingDown()) void tick();
      }
    })();

    pendingScriptRuns.add(runPromise);
    return initialRecord;
  }

  async function dispatchTask(
    task: ScheduledTask,
    triggerKind: ScheduleRunTriggerKind,
    scheduledFor: string,
    consumeSchedule: boolean,
    meta?: {
      input?: string;
      idempotencyKey?: string;
      triggerSource?: string;
      chainDepth?: number;
      visitedTaskIds?: readonly string[];
    },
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
      return dispatchScriptTask(task, triggerKind, scheduledFor, consumeSchedule, meta);
    }

    const nowDate = clock();
    const nowIso = nowDate.toISOString();
    const effectivePrompt = composeEffectivePrompt(task.prompt, meta?.input);
    const chainDepth = meta?.chainDepth ?? 0;
    const triggerSource = meta?.triggerSource ?? triggerKind;
    const externalKey = meta?.idempotencyKey ?? null;

    const resolved = await resolveTargetSession(task, nowDate);
    if ('skipReason' in resolved) {
      const record: ScheduledTaskRun = {
        id: randomUUID(),
        taskId: task.id,
        triggerKind,
        scheduledFor,
        targetSessionId: task.targetSessionId,
        runId: null,
        promptSnapshot: effectivePrompt,
        status: 'skipped',
        skipReason: resolved.skipReason,
        error: null,
        ...emptyScriptRunFields(),
        idempotencyKey: externalKey,
        triggerSource,
        chainDepth,
        createdAt: nowIso,
        finishedAt: nowIso,
      };
      store.transaction(() => {
        assertCurrent(task);
        store.repos.schedules.insertRun(record);
        const updatedAt = nextScheduleRevision(task.updatedAt, nowDate);
        if (resolved.skipReason === 'target_deleted') {
          if (task.targetSessionId) {
            store.repos.schedules.detachDeletedTarget(task, task.targetSessionId, updatedAt);
          }
        } else {
          store.repos.schedules.update({
            ...task,
            status: 'paused',
            pauseReason: resolved.skipReason,
            updatedAt,
          });
        }
      });
      emitTaskEvent(task, 'schedule.updated');
      return record;
    }

    const { sessionId, updatedTask } = resolved;
    if (
      sameSessionRunning(sessionId) &&
      task.overlapPolicy === 'skip' &&
      triggerKind !== 'manual'
    ) {
      const record: ScheduledTaskRun = {
        id: randomUUID(),
        taskId: task.id,
        triggerKind,
        scheduledFor,
        targetSessionId: sessionId,
        runId: null,
        promptSnapshot: effectivePrompt,
        status: 'skipped',
        skipReason: 'session_busy',
        error: null,
        ...emptyScriptRunFields(),
        idempotencyKey: externalKey,
        triggerSource,
        chainDepth,
        createdAt: nowIso,
        finishedAt: nowIso,
      };
      store.transaction(() => {
        assertCurrent(task);
        requireDispatchSession(task, sessionId);
        store.repos.schedules.insertRun(record);
        if (consumeSchedule) {
          store.repos.schedules.update(advanceTaskAfterOccurrence(updatedTask, nowDate, false));
        } else if (updatedTask !== task) {
          store.repos.schedules.update({
            ...updatedTask,
            updatedAt: nextScheduleRevision(task.updatedAt, nowDate),
          });
        }
      });
      emitTaskEvent(updatedTask, 'schedule.run.updated');
      return record;
    }

    const runRecordId = randomUUID();
    const runIdempotencyKey = externalKey
      ? deterministicUuid(`schedule:${task.id}:key:${externalKey}`)
      : triggerKind === 'scheduled' || triggerKind === 'misfire'
        ? deterministicUuid(`schedule:${task.id}:${scheduledFor}`)
        : runRecordId;

    const initialRecord: ScheduledTaskRun = {
      id: runRecordId,
      taskId: task.id,
      triggerKind,
      scheduledFor,
      targetSessionId: sessionId,
      runId: null,
      promptSnapshot: effectivePrompt,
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
      ? advanceTaskAfterOccurrence(updatedTask, nowDate, true)
      : {
          ...updatedTask,
          lastRunAt: nowIso,
          updatedAt: nextScheduleRevision(task.updatedAt, nowDate),
        };

    store.transaction(() => {
      assertCurrent(task);
      requireDispatchSession(task, sessionId);
      store.repos.schedules.insertRun(initialRecord);
      store.repos.schedules.update(nextTaskState);
    });

    const nextVisited = Array.from(new Set([...(meta?.visitedTaskIds ?? []), task.id]));

    try {
      const result = await createRun(
        sessionId,
        {
          text: effectivePrompt,
          idempotencyKey: runIdempotencyKey,
          mode: task.mode,
          executionPreference: task.executionPreference,
          ...(task.model ? { model: task.model } : {}),
          ...(task.effort ? { effort: task.effort } : {}),
          ...(task.approvalMode ? { approvalMode: task.approvalMode } : {}),
          ...(task.maxSearchChargeFen > 0 ? { maxSearchChargeFen: task.maxSearchChargeFen } : {}),
          scheduleMeta: {
            taskId: task.id,
            taskName: task.title,
            triggerKind,
            scheduledFor,
            triggerSource,
            chainDepth,
            visitedTaskIds: nextVisited,
          },
        },
        null,
        undefined,
        { targetProjectId: task.projectId, scheduleDispatch: { taskId: task.id, runRecordId } },
      );
      let persistedRunId: string | null = null;
      if (result.run) {
        try {
          persistedRunId = store.get('runs', result.run.id).id;
        } catch (error) {
          if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error;
        }
      }
      let updatedRecord = store.repos.schedules.findRunById(runRecordId) ?? initialRecord;
      if (
        persistedRunId &&
        updatedRecord.runId === null &&
        store.repos.schedules.associateRun(task.id, runRecordId, sessionId, persistedRunId)
      ) {
        updatedRecord = { ...updatedRecord, runId: persistedRunId };
      }
      if (result.run && !activeStatuses.includes(result.run.status)) {
        updatedRecord = finalizeRunRecord(updatedRecord, result.run.id) ?? updatedRecord;
      } else {
        emitTaskEvent(nextTaskState, 'schedule.run.updated');
        emitTaskEvent(nextTaskState, 'schedule.updated');
      }
      return updatedRecord;
    } catch (error) {
      const message = error instanceof Error ? error.message : '无法启动定时任务运行。';
      const failedAt = clock();
      const failedRecord =
        store.repos.schedules.updateRun(runRecordId, {
          status: 'failed',
          error: message,
          finishedAt: failedAt.toISOString(),
        }) ?? initialRecord;
      const latestTask = store.repos.schedules.find(task.id);
      if (latestTask?.updatedAt === nextTaskState.updatedAt) {
        const failures = latestTask.consecutiveFailures + 1;
        const autoPaused =
          failures >= SCHEDULE_CONSECUTIVE_FAILURE_LIMIT &&
          latestTask.pauseReason !== 'target_deleted';
        store.repos.schedules.update({
          ...latestTask,
          consecutiveFailures: failures,
          status: autoPaused ? 'paused' : latestTask.status,
          pauseReason: autoPaused ? 'consecutive_failures' : latestTask.pauseReason,
          updatedAt: nextScheduleRevision(latestTask.updatedAt, failedAt),
        });
        emitTaskEvent(latestTask, 'schedule.updated');
      }
      emitTaskEvent(nextTaskState, 'schedule.run.updated');
      return failedRecord;
    }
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
        const record: ScheduledTaskRun = {
          id: randomUUID(),
          taskId: task.id,
          triggerKind: 'misfire',
          scheduledFor: task.nextRunAt,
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
          if (!store.repos.schedules.findRunByIdempotency(task.id, 'misfire', task.nextRunAt!)) {
            store.repos.schedules.insertRun(record);
          }
          store.repos.schedules.update(advanceTaskAfterOccurrence(task, nowDate, false));
        });
        emitTaskEvent(task, 'schedule.updated');
        continue;
      }

      if (task.executorKind === 'script') {
        if (activeScriptTasks.size >= SCHEDULE_SCRIPT_CONCURRENCY_CAP) {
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
        ? activeScriptTasks.size >= SCHEDULE_SCRIPT_CONCURRENCY_CAP
        : store.repos.runs.listActive().length >= SCHEDULE_CONCURRENCY_CAP;

    if (
      options.triggerKind !== 'manual' &&
      concurrencyReached &&
      task.overlapPolicy === 'skip'
    ) {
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

  function finalizeRunRecord(
    record: ScheduledTaskRun,
    runId: string,
  ): ScheduledTaskRun | undefined {
    if (record.status !== 'dispatched') return record;
    let runStatus: string | undefined;
    let runError: string | null = null;
    try {
      const run = store.get('runs', runId);
      runStatus = run.status;
      runError = run.error;
    } catch {
      runStatus = 'failed';
    }
    const succeeded = runStatus === 'completed';
    const finishedAt = clock();
    const assistantText = store
      .list('messages')
      .filter((msg) => msg.runId === runId && msg.role === 'assistant')
      .map((msg) => msg.text)
      .join('\n');
    const durationMs = Math.max(0, finishedAt.getTime() - new Date(record.createdAt).getTime());
    const maxBytes = 64 * 1024;
    const assistantBuf = Buffer.from(assistantText, 'utf8');
    const outputTruncated = assistantBuf.length > maxBytes;
    const stdout = assistantText
      ? (outputTruncated ? assistantBuf.subarray(0, maxBytes).toString('utf8') : assistantText)
      : null;
    const updated = store.repos.schedules.updateRun(record.id, {
      status: succeeded ? 'completed' : 'failed',
      error: succeeded ? null : (runError ?? `运行以状态 ${runStatus ?? 'unknown'} 结束。`),
      durationMs,
      stdout,
      outputTruncated,
      finishedAt: finishedAt.toISOString(),
    });
    const task = store.repos.schedules.find(record.taskId);
    if (task) {
      if (task.targetMode === 'new' || task.targetSessionId === record.targetSessionId) {
        const failures = succeeded ? 0 : task.consecutiveFailures + 1;
        const autoPaused = !succeeded && failures >= SCHEDULE_CONSECUTIVE_FAILURE_LIMIT;
        store.repos.schedules.update({
          ...task,
          consecutiveFailures: failures,
          status: autoPaused ? 'paused' : task.status,
          pauseReason: autoPaused ? 'consecutive_failures' : task.pauseReason,
          updatedAt: nextScheduleRevision(task.updatedAt, finishedAt),
        });
      }
      const notify = shouldNotifyScheduledRun(task.notifyPolicy, succeeded, assistantText);
      emitTaskEvent(task, 'schedule.updated');
      store.event(`schedule-${task.id}`, eventSessionId(task), 'schedule.run.updated', {
        taskId: task.id,
        taskTitle: task.title,
        projectId: task.projectId,
        runId,
        status: succeeded ? 'completed' : 'failed',
        notify,
        notifyPolicy: task.notifyPolicy,
        summary: assistantText.slice(0, 3500),
        error: succeeded ? null : (runError ?? null),
      });
    }
    return updated;
  }

  const onRunEvent = (event: RunEvent) => {
    if (event.type !== 'run.finished') return;
    const record = store.repos.schedules.findRunByRunId(event.runId);
    if (record && record.status === 'dispatched') {
      finalizeRunRecord(record, event.runId);
    }
    if (started && !isShuttingDown()) void tick();
  };

  function start(): void {
    if (started) return;
    started = true;
    scriptStopController = new AbortController();
    store.events.on('event', onRunEvent);
    void tick();
  }

  async function drainScripts(): Promise<void> {
    if (pendingScriptRuns.size === 0) return;
    await Promise.allSettled([...pendingScriptRuns]);
  }

  async function stop(): Promise<void> {
    started = false;
    clearTimer();
    scriptStopController.abort();
    store.events.off('event', onRunEvent);
    await runningTick;
    await drainScripts();
  }

  return {
    start,
    stop,
    tick,
    drainScripts,
    reschedule: armTimer,
    wakeFromSuspend: () => {
      if (started && !isShuttingDown()) void tick();
    },
    trigger,
    runNow,
  };
}

export type ScheduleScheduler = ReturnType<typeof createScheduleScheduler>;
