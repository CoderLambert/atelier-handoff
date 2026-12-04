/**
 * @file 负责定时 Agent 任务的目标会话解析、运行派发与运行完成态回写。
 * @implementation 按 targetMode 校验或创建目标会话，处理重叠跳过与运行启动失败熔断，并在 run.finished 时汇总助手输出、更新连续失败计数与通知事件。
 * @updated 2026-12-04T15:00:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '../../../shared/errors.js';
import {
  SCHEDULE_CONSECUTIVE_FAILURE_LIMIT,
  type ScheduledTask,
  type ScheduledTaskRun,
  type ScheduleRunTriggerKind,
} from '../../../shared/schedules.js';
import { activeStatuses, type Session } from '../../../shared/types.js';
import type { StartRun } from '../runs/create-run.js';
import { nextScheduleRevision } from './revision.js';
import {
  advanceTaskAfterOccurrence,
  composeEffectivePrompt,
  deterministicUuid,
  emptyScriptRunFields,
  formatScheduleSessionTitle,
  shouldNotifyScheduledRun,
} from './scheduler-helpers.js';
import { isUnavailableScheduleTarget, requireScheduleTarget } from './target.js';
import type { DispatchTaskMeta, SchedulerStore } from './types.js';

export interface AgentDispatcherDeps {
  store: SchedulerStore;
  createSession(input: {
    projectId: string;
    agentRevisionId?: string;
    title?: string;
    origin?: 'schedule';
  }): Promise<Session>;
  createRun: StartRun;
  sameSessionRunning(sessionId: string): boolean;
  clock: () => Date;
  assertCurrent: (task: ScheduledTask) => void;
  eventSessionId: (task: Pick<ScheduledTask, 'targetSessionId' | 'projectId'>) => string;
  emitTaskEvent: (
    task: Pick<ScheduledTask, 'id' | 'targetSessionId' | 'projectId'>,
    type: string,
  ) => void;
}

export function createAgentTaskDispatcher(deps: AgentDispatcherDeps) {
  function requireDispatchSession(task: ScheduledTask, sessionId: string): void {
    try {
      requireScheduleTarget(deps.store, task.projectId, sessionId);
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
      task.targetMode !== 'new' &&
      target !== null &&
      deps.store.repos.sessionDeletion.contains(target);
    if (task.targetMode === 'session') {
      if (deleted || (target === null && task.pauseReason === 'target_deleted')) {
        return { skipReason: 'target_deleted' };
      }
      if (target === null) return { skipReason: 'target_missing' };
    }
    if (task.targetMode !== 'new' && target !== null && !deleted) {
      try {
        requireScheduleTarget(deps.store, task.projectId, target);
        return { sessionId: target, updatedTask: task };
      } catch (error) {
        if (!isUnavailableScheduleTarget(error)) throw error;
        return {
          skipReason:
            error.code === 'SCHEDULE_TARGET_ARCHIVED' ? 'target_archived' : 'target_missing',
        };
      }
    }
    deps.store.get('projects', task.projectId);
    const title = formatScheduleSessionTitle(task, nowDate);
    const session = await deps.createSession({
      projectId: task.projectId,
      ...(task.agentRevisionId ? { agentRevisionId: task.agentRevisionId } : {}),
      title,
      origin: 'schedule',
    });
    const updatedTask =
      task.targetMode === 'new_once' ? { ...task, targetSessionId: session.id } : task;
    return { sessionId: session.id, updatedTask };
  }

  function finalizeRunRecord(
    record: ScheduledTaskRun,
    runId: string,
  ): ScheduledTaskRun | undefined {
    if (record.status !== 'dispatched') return record;
    let runStatus: string | undefined;
    let runError: string | null = null;
    try {
      const run = deps.store.get('runs', runId);
      runStatus = run.status;
      runError = run.error;
    } catch {
      runStatus = 'failed';
    }
    const succeeded = runStatus === 'completed';
    const finishedAt = deps.clock();
    const assistantText = deps.store
      .list('messages')
      .filter((msg) => msg.runId === runId && msg.role === 'assistant')
      .map((msg) => msg.text)
      .join('\n');
    const durationMs = Math.max(0, finishedAt.getTime() - new Date(record.createdAt).getTime());
    const maxBytes = 64 * 1024;
    const assistantBuf = Buffer.from(assistantText, 'utf8');
    const outputTruncated = assistantBuf.length > maxBytes;
    const stdout = assistantText
      ? outputTruncated
        ? assistantBuf.subarray(0, maxBytes).toString('utf8')
        : assistantText
      : null;
    const updated = deps.store.repos.schedules.updateRun(record.id, {
      status: succeeded ? 'completed' : 'failed',
      error: succeeded ? null : (runError ?? `运行以状态 ${runStatus ?? 'unknown'} 结束。`),
      durationMs,
      stdout,
      outputTruncated,
      finishedAt: finishedAt.toISOString(),
    });
    const task = deps.store.repos.schedules.find(record.taskId);
    if (task) {
      if (task.targetMode === 'new' || task.targetSessionId === record.targetSessionId) {
        const failures = succeeded ? 0 : task.consecutiveFailures + 1;
        const autoPaused = !succeeded && failures >= SCHEDULE_CONSECUTIVE_FAILURE_LIMIT;
        deps.store.repos.schedules.update({
          ...task,
          consecutiveFailures: failures,
          status: autoPaused ? 'paused' : task.status,
          pauseReason: autoPaused ? 'consecutive_failures' : task.pauseReason,
          updatedAt: nextScheduleRevision(task.updatedAt, finishedAt),
        });
      }
      const notify = shouldNotifyScheduledRun(task.notifyPolicy, succeeded, assistantText);
      deps.emitTaskEvent(task, 'schedule.updated');
      deps.store.event(`schedule-${task.id}`, deps.eventSessionId(task), 'schedule.run.updated', {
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

  async function dispatchAgentTask(
    task: ScheduledTask,
    triggerKind: ScheduleRunTriggerKind,
    scheduledFor: string,
    consumeSchedule: boolean,
    meta?: DispatchTaskMeta,
  ): Promise<ScheduledTaskRun> {
    const nowDate = deps.clock();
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
      deps.store.transaction(() => {
        deps.assertCurrent(task);
        deps.store.repos.schedules.insertRun(record);
        const updatedAt = nextScheduleRevision(task.updatedAt, nowDate);
        if (resolved.skipReason === 'target_deleted') {
          if (task.targetSessionId) {
            deps.store.repos.schedules.detachDeletedTarget(task, task.targetSessionId, updatedAt);
          }
        } else {
          deps.store.repos.schedules.update({
            ...task,
            status: 'paused',
            pauseReason: resolved.skipReason,
            updatedAt,
          });
        }
      });
      deps.emitTaskEvent(task, 'schedule.updated');
      return record;
    }

    const { sessionId, updatedTask } = resolved;
    if (
      deps.sameSessionRunning(sessionId) &&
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
      deps.store.transaction(() => {
        deps.assertCurrent(task);
        requireDispatchSession(task, sessionId);
        deps.store.repos.schedules.insertRun(record);
        if (consumeSchedule) {
          deps.store.repos.schedules.update(
            advanceTaskAfterOccurrence(updatedTask, nowDate, false),
          );
        } else if (updatedTask !== task) {
          deps.store.repos.schedules.update({
            ...updatedTask,
            updatedAt: nextScheduleRevision(task.updatedAt, nowDate),
          });
        }
      });
      deps.emitTaskEvent(updatedTask, 'schedule.run.updated');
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

    deps.store.transaction(() => {
      deps.assertCurrent(task);
      requireDispatchSession(task, sessionId);
      deps.store.repos.schedules.insertRun(initialRecord);
      deps.store.repos.schedules.update(nextTaskState);
    });

    const nextVisited = Array.from(new Set([...(meta?.visitedTaskIds ?? []), task.id]));

    try {
      const result = await deps.createRun(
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
          persistedRunId = deps.store.get('runs', result.run.id).id;
        } catch (error) {
          if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error;
        }
      }
      let updatedRecord = deps.store.repos.schedules.findRunById(runRecordId) ?? initialRecord;
      if (
        persistedRunId &&
        updatedRecord.runId === null &&
        deps.store.repos.schedules.associateRun(task.id, runRecordId, sessionId, persistedRunId)
      ) {
        updatedRecord = { ...updatedRecord, runId: persistedRunId };
      }
      if (result.run && !activeStatuses.includes(result.run.status)) {
        updatedRecord = finalizeRunRecord(updatedRecord, result.run.id) ?? updatedRecord;
      } else {
        deps.emitTaskEvent(nextTaskState, 'schedule.run.updated');
        deps.emitTaskEvent(nextTaskState, 'schedule.updated');
      }
      return updatedRecord;
    } catch (error) {
      const message = error instanceof Error ? error.message : '无法启动定时任务运行。';
      const failedAt = deps.clock();
      const failedRecord =
        deps.store.repos.schedules.updateRun(runRecordId, {
          status: 'failed',
          error: message,
          finishedAt: failedAt.toISOString(),
        }) ?? initialRecord;
      const latestTask = deps.store.repos.schedules.find(task.id);
      if (latestTask?.updatedAt === nextTaskState.updatedAt) {
        const failures = latestTask.consecutiveFailures + 1;
        const autoPaused =
          failures >= SCHEDULE_CONSECUTIVE_FAILURE_LIMIT &&
          latestTask.pauseReason !== 'target_deleted';
        deps.store.repos.schedules.update({
          ...latestTask,
          consecutiveFailures: failures,
          status: autoPaused ? 'paused' : latestTask.status,
          pauseReason: autoPaused ? 'consecutive_failures' : latestTask.pauseReason,
          updatedAt: nextScheduleRevision(latestTask.updatedAt, failedAt),
        });
        deps.emitTaskEvent(latestTask, 'schedule.updated');
      }
      deps.emitTaskEvent(nextTaskState, 'schedule.run.updated');
      return failedRecord;
    }
  }

  return {
    dispatchAgentTask,
    finalizeRunRecord,
  };
}
