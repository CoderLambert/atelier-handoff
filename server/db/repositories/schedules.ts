/**
 * @file 提供定时任务及触发历史的 Drizzle SQLite 仓储。
 * @implementation 负责任务增删改查、按执行类型筛选、别名寻址、远程令牌哈希存储、到期扫描、输出哈希查询与 200 条上限裁剪。
 * @updated 2026-12-02T08:15:00-06:00
 */
import type { z } from 'zod';
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, notInArray, or } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { AppError } from '../../../shared/errors.js';
import {
  SCHEDULE_HISTORY_LIMIT,
  scheduledTaskRunSchema,
  scheduledTaskSchema,
  scheduleTimingSchema,
  type ScheduledTask,
  type ScheduledTaskRun,
  type ScheduleExecutorKind,
  type ScheduleStatus,
} from '../../../shared/schedules.js';
import { scheduledTaskRuns, scheduledTasks } from '../schema/schedules.js';

type TaskRow = typeof scheduledTasks.$inferSelect;
type RunRow = typeof scheduledTaskRuns.$inferSelect;

function toTask(row: TaskRow): ScheduledTask {
  return scheduledTaskSchema.parse({
    id: row.id,
    projectId: row.projectId,
    executorKind: row.executorKind ?? 'agent',
    slug: row.slug ?? null,
    targetMode: row.targetMode,
    targetSessionId: row.targetSessionId,
    agentRevisionId: row.agentRevisionId,
    model: row.model ?? null,
    effort: row.effort ?? null,
    title: row.title,
    prompt: row.prompt,
    scriptCwd: row.scriptCwd ?? null,
    scriptEnvPolicy: row.scriptEnvPolicy ?? 'host_inherit',
    callbackCondition: row.callbackCondition ?? null,
    callbackTaskId: row.callbackTaskId ?? null,
    notifyTelegram: Boolean(row.notifyTelegram),
    notifyTelegramChatId: row.notifyTelegramChatId ?? null,
    timing: scheduleTimingSchema.parse(JSON.parse(row.timingJson) as unknown),
    timeZone: row.timeZone,
    mode: row.mode,
    executionPreference: row.executionPreference,
    approvalMode: row.approvalMode,
    maxSearchChargeFen: row.maxSearchChargeFen,
    timeoutMs: row.timeoutMs,
    misfirePolicy: row.misfirePolicy,
    overlapPolicy: row.overlapPolicy,
    notifyPolicy: row.notifyPolicy,
    remoteTriggerEnabled: Boolean(row.remoteTriggerEnabled),
    hasTriggerToken: Boolean(row.triggerTokenHash),
    status: row.status,
    pauseReason: row.pauseReason,
    nextRunAt: row.nextRunAt,
    lastRunAt: row.lastRunAt,
    consecutiveFailures: row.consecutiveFailures,
    createdBy: row.createdBy,
    createdSessionId: row.createdSessionId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

function toTaskMutableColumns(task: ScheduledTask) {
  return {
    projectId: task.projectId,
    executorKind: task.executorKind,
    slug: task.slug,
    targetMode: task.targetMode,
    targetSessionId: task.targetSessionId,
    agentRevisionId: task.agentRevisionId,
    model: task.model,
    effort: task.effort,
    title: task.title,
    prompt: task.prompt,
    scriptCwd: task.scriptCwd,
    scriptEnvPolicy: task.scriptEnvPolicy,
    callbackCondition: task.callbackCondition,
    callbackTaskId: task.callbackTaskId,
    notifyTelegram: task.notifyTelegram ? 1 : 0,
    notifyTelegramChatId: task.notifyTelegramChatId,
    timingKind: task.timing.kind,
    timingJson: JSON.stringify(task.timing),
    timeZone: task.timeZone,
    mode: task.mode,
    executionPreference: task.executionPreference,
    approvalMode: task.approvalMode,
    maxSearchChargeFen: task.maxSearchChargeFen,
    timeoutMs: task.timeoutMs,
    misfirePolicy: task.misfirePolicy,
    overlapPolicy: task.overlapPolicy,
    notifyPolicy: task.notifyPolicy,
    remoteTriggerEnabled: task.remoteTriggerEnabled ? 1 : 0,
    status: task.status,
    pauseReason: task.pauseReason,
    nextRunAt: task.nextRunAt,
    lastRunAt: task.lastRunAt,
    consecutiveFailures: task.consecutiveFailures,
    createdBy: task.createdBy,
    createdSessionId: task.createdSessionId,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

function toTaskRun(row: RunRow): ScheduledTaskRun {
  return scheduledTaskRunSchema.parse({
    id: row.id,
    taskId: row.taskId,
    triggerKind: row.triggerKind,
    scheduledFor: row.scheduledFor,
    targetSessionId: row.targetSessionId,
    runId: row.runId,
    promptSnapshot: row.promptSnapshot,
    status: row.status,
    skipReason: row.skipReason,
    error: row.error,
    exitCode: row.exitCode ?? null,
    durationMs: row.durationMs ?? null,
    stdout: row.stdout ?? null,
    stderr: row.stderr ?? null,
    outputTruncated: Boolean(row.outputTruncated),
    outputHash: row.outputHash ?? null,
    outputChanged: row.outputChanged === null || row.outputChanged === undefined ? null : Boolean(row.outputChanged),
    idempotencyKey: row.idempotencyKey ?? null,
    triggerSource: row.triggerSource ?? null,
    chainDepth: row.chainDepth ?? 0,
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
  });
}

export function scheduleRepository(orm: BetterSQLite3Database) {
  function list(filter?: {
    projectId?: string;
    status?: ScheduleStatus;
    executorKind?: ScheduleExecutorKind;
  }): ScheduledTask[] {
    const conditions = [];
    if (filter?.projectId) conditions.push(eq(scheduledTasks.projectId, filter.projectId));
    if (filter?.status) conditions.push(eq(scheduledTasks.status, filter.status));
    if (filter?.executorKind) conditions.push(eq(scheduledTasks.executorKind, filter.executorKind));
    const query = orm.select().from(scheduledTasks);
    const rows = (conditions.length > 0 ? query.where(and(...conditions)) : query)
      .orderBy(desc(scheduledTasks.updatedAt))
      .all();
    return rows.map(toTask);
  }

  function find(id: string): ScheduledTask | undefined {
    const row = orm.select().from(scheduledTasks).where(eq(scheduledTasks.id, id)).get();
    return row ? toTask(row) : undefined;
  }

  function get(id: string): ScheduledTask {
    const task = find(id);
    if (!task) throw new AppError('NOT_FOUND', '定时任务不存在。', 404);
    return task;
  }

  function findBySlug(projectId: string, slug: string): ScheduledTask | undefined {
    const row = orm
      .select()
      .from(scheduledTasks)
      .where(and(eq(scheduledTasks.projectId, projectId), eq(scheduledTasks.slug, slug)))
      .get();
    return row ? toTask(row) : undefined;
  }

  function findByIdOrSlug(idOrSlug: string, projectId?: string): ScheduledTask | undefined {
    const byId = find(idOrSlug);
    if (byId) {
      if (projectId && byId.projectId !== projectId) return undefined;
      return byId;
    }
    if (projectId) return findBySlug(projectId, idOrSlug);
    const matches = orm
      .select()
      .from(scheduledTasks)
      .where(eq(scheduledTasks.slug, idOrSlug))
      .all();
    if (matches.length === 0) return undefined;
    if (matches.length > 1) {
      throw new AppError(
        'SCHEDULE_AMBIGUOUS_SLUG',
        `存在多个别名为「${idOrSlug}」的任务，请使用任务 ID 或指定项目触发。`,
        409,
      );
    }
    return toTask(matches[0]!);
  }

  function getTriggerAuth(
    id: string,
  ): { remoteTriggerEnabled: boolean; triggerTokenHash: string | null } | undefined {
    const row = orm
      .select({
        remoteTriggerEnabled: scheduledTasks.remoteTriggerEnabled,
        triggerTokenHash: scheduledTasks.triggerTokenHash,
      })
      .from(scheduledTasks)
      .where(eq(scheduledTasks.id, id))
      .get();
    if (!row) return undefined;
    return {
      remoteTriggerEnabled: Boolean(row.remoteTriggerEnabled),
      triggerTokenHash: row.triggerTokenHash ?? null,
    };
  }

  function setTriggerToken(
    id: string,
    hash: string | null,
    enabled: boolean,
    updatedAt: string,
  ): ScheduledTask {
    const result = orm
      .update(scheduledTasks)
      .set({
        triggerTokenHash: hash,
        remoteTriggerEnabled: enabled ? 1 : 0,
        updatedAt,
      })
      .where(eq(scheduledTasks.id, id))
      .run();
    if (result.changes === 0) throw new AppError('NOT_FOUND', '定时任务不存在。', 404);
    return get(id);
  }

  function listDue(atIso: string): ScheduledTask[] {
    const rows = orm
      .select()
      .from(scheduledTasks)
      .where(
        and(
          eq(scheduledTasks.status, 'active'),
          isNotNull(scheduledTasks.nextRunAt),
          lte(scheduledTasks.nextRunAt, atIso),
        ),
      )
      .orderBy(asc(scheduledTasks.nextRunAt))
      .all();
    return rows.map(toTask);
  }

  function nextDue(): ScheduledTask | undefined {
    const row = orm
      .select()
      .from(scheduledTasks)
      .where(and(eq(scheduledTasks.status, 'active'), isNotNull(scheduledTasks.nextRunAt)))
      .orderBy(asc(scheduledTasks.nextRunAt))
      .limit(1)
      .get();
    return row ? toTask(row) : undefined;
  }

  function listByTargetSession(sessionId: string): ScheduledTask[] {
    return orm
      .select()
      .from(scheduledTasks)
      .where(
        and(
          eq(scheduledTasks.executorKind, 'agent'),
          eq(scheduledTasks.targetSessionId, sessionId),
          inArray(scheduledTasks.targetMode, ['session', 'new_once']),
        ),
      )
      .all()
      .map(toTask);
  }

  function listDeletionTargets(sessionId: string) {
    return orm
      .select({
        id: scheduledTasks.id,
        targetMode: scheduledTasks.targetMode,
        status: scheduledTasks.status,
        updatedAt: scheduledTasks.updatedAt,
      })
      .from(scheduledTasks)
      .where(
        and(
          eq(scheduledTasks.executorKind, 'agent'),
          eq(scheduledTasks.targetSessionId, sessionId),
          inArray(scheduledTasks.targetMode, ['session', 'new_once']),
        ),
      )
      .orderBy(asc(scheduledTasks.id))
      .all();
  }

  function detachDeletedTarget(
    task: ReturnType<typeof listDeletionTargets>[number],
    sessionId: string,
    updatedAt: string,
  ) {
    const pause = task.targetMode === 'session' && task.status === 'active';
    return orm
      .update(scheduledTasks)
      .set({
        targetSessionId: null,
        updatedAt,
        ...(pause ? { status: 'paused', pauseReason: 'target_deleted' } : {}),
      })
      .where(
        and(
          eq(scheduledTasks.id, task.id),
          eq(scheduledTasks.targetSessionId, sessionId),
          eq(scheduledTasks.targetMode, task.targetMode),
        ),
      )
      .returning({ id: scheduledTasks.id, projectId: scheduledTasks.projectId })
      .get();
  }

  function insert(rawTask: z.input<typeof scheduledTaskSchema>): ScheduledTask {
    const task = scheduledTaskSchema.parse(rawTask);
    orm
      .insert(scheduledTasks)
      .values({
        id: task.id,
        ...toTaskMutableColumns(task),
        triggerTokenHash: null,
      })
      .run();
    return task;
  }

  function update(task: ScheduledTask): ScheduledTask {
    const result = orm
      .update(scheduledTasks)
      .set(toTaskMutableColumns(task))
      .where(eq(scheduledTasks.id, task.id))
      .run();
    if (result.changes === 0) throw new AppError('NOT_FOUND', '定时任务不存在。', 404);
    return task;
  }

  function remove(id: string): boolean {
    const result = orm.delete(scheduledTasks).where(eq(scheduledTasks.id, id)).run();
    return result.changes > 0;
  }

  function pruneRuns(taskId: string): void {
    const keep = orm
      .select({ id: scheduledTaskRuns.id })
      .from(scheduledTaskRuns)
      .where(eq(scheduledTaskRuns.taskId, taskId))
      .orderBy(desc(scheduledTaskRuns.createdAt))
      .limit(SCHEDULE_HISTORY_LIMIT)
      .all()
      .map((entry) => entry.id);
    if (keep.length < SCHEDULE_HISTORY_LIMIT) return;
    // Dispatched records also authorize queued turns, so they are not just history.
    orm
      .delete(scheduledTaskRuns)
      .where(
        and(
          eq(scheduledTaskRuns.taskId, taskId),
          notInArray(scheduledTaskRuns.id, keep),
          inArray(scheduledTaskRuns.status, ['completed', 'failed', 'skipped']),
        ),
      )
      .run();
  }

  function insertRun(rawRecord: z.input<typeof scheduledTaskRunSchema>): ScheduledTaskRun {
    const record = scheduledTaskRunSchema.parse(rawRecord);
    orm
      .insert(scheduledTaskRuns)
      .values({
        id: record.id,
        taskId: record.taskId,
        triggerKind: record.triggerKind,
        scheduledFor: record.scheduledFor,
        targetSessionId: record.targetSessionId,
        runId: record.runId,
        promptSnapshot: record.promptSnapshot,
        status: record.status,
        skipReason: record.skipReason,
        error: record.error,
        exitCode: record.exitCode,
        durationMs: record.durationMs,
        stdout: record.stdout,
        stderr: record.stderr,
        outputTruncated: record.outputTruncated ? 1 : 0,
        outputHash: record.outputHash,
        outputChanged:
          record.outputChanged === null ? null : record.outputChanged ? 1 : 0,
        idempotencyKey: record.idempotencyKey,
        triggerSource: record.triggerSource,
        chainDepth: record.chainDepth,
        createdAt: record.createdAt,
        finishedAt: record.finishedAt,
      })
      .run();
    pruneRuns(record.taskId);
    return record;
  }

  function findRunById(id: string): ScheduledTaskRun | undefined {
    const row = orm.select().from(scheduledTaskRuns).where(eq(scheduledTaskRuns.id, id)).get();
    return row ? toTaskRun(row) : undefined;
  }

  function findRunByKey(taskId: string, idempotencyKey: string): ScheduledTaskRun | undefined {
    const row = orm
      .select()
      .from(scheduledTaskRuns)
      .where(
        and(
          eq(scheduledTaskRuns.taskId, taskId),
          eq(scheduledTaskRuns.idempotencyKey, idempotencyKey),
        ),
      )
      .get();
    return row ? toTaskRun(row) : undefined;
  }

  function findRunByIdempotency(
    taskId: string,
    triggerKind: 'scheduled' | 'misfire',
    scheduledFor: string,
  ): ScheduledTaskRun | undefined {
    const row = orm
      .select()
      .from(scheduledTaskRuns)
      .where(
        and(
          eq(scheduledTaskRuns.taskId, taskId),
          eq(scheduledTaskRuns.triggerKind, triggerKind),
          eq(scheduledTaskRuns.scheduledFor, scheduledFor),
        ),
      )
      .get();
    return row ? toTaskRun(row) : undefined;
  }

  function findRunByRunId(runId: string): ScheduledTaskRun | undefined {
    const row = orm
      .select()
      .from(scheduledTaskRuns)
      .where(eq(scheduledTaskRuns.runId, runId))
      .get();
    return row ? toTaskRun(row) : undefined;
  }

  function findLastSuccessfulOutputHash(
    taskId: string,
    excludeRunId?: string,
  ): string | null {
    const conditions = [
      eq(scheduledTaskRuns.taskId, taskId),
      eq(scheduledTaskRuns.status, 'completed'),
      isNotNull(scheduledTaskRuns.outputHash),
    ];
    if (excludeRunId) {
      conditions.push(notInArray(scheduledTaskRuns.id, [excludeRunId]));
    }
    const row = orm
      .select({ outputHash: scheduledTaskRuns.outputHash })
      .from(scheduledTaskRuns)
      .where(and(...conditions))
      .orderBy(desc(scheduledTaskRuns.createdAt))
      .limit(1)
      .get();
    return row?.outputHash ?? null;
  }

  function associateRun(
    taskId: string,
    runRecordId: string,
    targetSessionId: string,
    runId: string,
  ) {
    return (
      orm
        .update(scheduledTaskRuns)
        .set({ runId })
        .where(
          and(
            eq(scheduledTaskRuns.id, runRecordId),
            eq(scheduledTaskRuns.taskId, taskId),
            eq(scheduledTaskRuns.targetSessionId, targetSessionId),
            eq(scheduledTaskRuns.status, 'dispatched'),
            or(isNull(scheduledTaskRuns.runId), eq(scheduledTaskRuns.runId, runId)),
          ),
        )
        .run().changes === 1
    );
  }

  function updateRun(
    id: string,
    patch: Partial<
      Pick<
        ScheduledTaskRun,
        | 'runId'
        | 'targetSessionId'
        | 'status'
        | 'skipReason'
        | 'error'
        | 'exitCode'
        | 'durationMs'
        | 'stdout'
        | 'stderr'
        | 'outputTruncated'
        | 'outputHash'
        | 'outputChanged'
        | 'finishedAt'
      >
    >,
  ): ScheduledTaskRun | undefined {
    const existing = orm.select().from(scheduledTaskRuns).where(eq(scheduledTaskRuns.id, id)).get();
    if (!existing) return undefined;
    const next: ScheduledTaskRun = {
      ...toTaskRun(existing),
      ...patch,
    };
    orm
      .update(scheduledTaskRuns)
      .set({
        runId: next.runId,
        targetSessionId: next.targetSessionId,
        status: next.status,
        skipReason: next.skipReason,
        error: next.error,
        exitCode: next.exitCode,
        durationMs: next.durationMs,
        stdout: next.stdout,
        stderr: next.stderr,
        outputTruncated: next.outputTruncated ? 1 : 0,
        outputHash: next.outputHash,
        outputChanged: next.outputChanged === null ? null : next.outputChanged ? 1 : 0,
        finishedAt: next.finishedAt,
      })
      .where(eq(scheduledTaskRuns.id, id))
      .run();
    return next;
  }

  function listRuns(taskId: string, limit = 50): ScheduledTaskRun[] {
    const bounded = Math.max(1, Math.min(limit, SCHEDULE_HISTORY_LIMIT));
    return orm
      .select()
      .from(scheduledTaskRuns)
      .where(eq(scheduledTaskRuns.taskId, taskId))
      .orderBy(desc(scheduledTaskRuns.createdAt))
      .limit(bounded)
      .all()
      .map(toTaskRun);
  }

  function listDispatchedRuns(): ScheduledTaskRun[] {
    return orm
      .select()
      .from(scheduledTaskRuns)
      .where(inArray(scheduledTaskRuns.status, ['dispatched']))
      .all()
      .map(toTaskRun);
  }

  return {
    list,
    find,
    get,
    findBySlug,
    findByIdOrSlug,
    getTriggerAuth,
    setTriggerToken,
    listDue,
    nextDue,
    listByTargetSession,
    listDeletionTargets,
    detachDeletedTarget,
    insert,
    update,
    remove,
    insertRun,
    findRunById,
    findRunByKey,
    findRunByIdempotency,
    findRunByRunId,
    findLastSuccessfulOutputHash,
    associateRun,
    updateRun,
    listRuns,
    listDispatchedRuns,
  };
}

export type ScheduleRepository = ReturnType<typeof scheduleRepository>;
