/**
 * @file 实现并行分支编排波次与任务卡的类型化 Drizzle SQLite 仓储。
 * @implementation 提供具名波次/任务读写、JSON 字段 Zod 校验还原、跨波次 ID 冲突防护与分支名唯一性错误映射，零手工 SQL。
 * @updated 2027-01-02T12:25:00+08:00
 */
import { and, asc, desc, eq, inArray, lt, ne } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  branchGitStateSchema,
  branchTaskStatusSchema,
  cloudApprovalRequestSchema,
  cloudBindingSchema,
  executorKindSchema,
  localBindingSchema,
  orchestrationWaveStatusSchema,
  waveTimelineActorSchema,
  waveTimelineCategorySchema,
  type BranchTaskCard,
  type BranchTaskStatus,
  type OrchestrationWave,
  type OrchestrationWaveStatus,
  type WaveTimelineActor,
  type WaveTimelineCategory,
  type WaveTimelineEvent,
} from '#shared/branch-orchestration/index.js';
import {
  branchOrchestrationEvents,
  branchOrchestrationTasks,
  branchOrchestrationWaves,
} from '../schema/branch-orchestration.js';

const stringArraySchema = z.array(z.string());

function parseJsonColumn<T>(raw: string | null | undefined, schema: z.ZodType<T>): T | null {
  if (!raw) return null;
  return schema.parse(JSON.parse(raw));
}

function mapWave(row: typeof branchOrchestrationWaves.$inferSelect): OrchestrationWave {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    parentBranch: row.parentBranch,
    baseCommit: row.baseCommit,
    checkpointCommit: row.checkpointCommit ?? null,
    designDocPath: row.designDocPath ?? null,
    coordinatorSessionId: row.coordinatorSessionId ?? null,
    status: orchestrationWaveStatusSchema.parse(row.status),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapTask(row: typeof branchOrchestrationTasks.$inferSelect): BranchTaskCard {
  return {
    id: row.id,
    waveId: row.waveId,
    ticketId: row.ticketId ?? null,
    title: row.title,
    branchName: row.branchName,
    baseCommit: row.baseCommit,
    executor: executorKindSchema.parse(row.executor),
    status: branchTaskStatusSchema.parse(row.status),
    exclusivePaths: stringArraySchema.parse(JSON.parse(row.exclusivePathsJson)),
    sharedAppendPaths: stringArraySchema.parse(JSON.parse(row.sharedAppendPathsJson)),
    verificationCommands: stringArraySchema.parse(JSON.parse(row.verificationCommandsJson)),
    promptText: row.promptText,
    dependsOnTaskIds: stringArraySchema.parse(JSON.parse(row.dependsOnTaskIdsJson)),
    localBinding: parseJsonColumn(row.localBindingJson, localBindingSchema),
    cloudBinding: parseJsonColumn(row.cloudBindingJson, cloudBindingSchema),
    pendingApproval: parseJsonColumn(row.pendingApprovalJson, cloudApprovalRequestSchema),
    gitState: parseJsonColumn(row.gitStateJson, branchGitStateSchema),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: unknown }).code;
  return code === 'SQLITE_CONSTRAINT_UNIQUE' || error.message.includes('UNIQUE constraint failed');
}

export function branchOrchestrationRepository(db: BetterSQLite3Database) {
  function insertWaveRow(
    executor: Pick<BetterSQLite3Database, 'insert'>,
    wave: OrchestrationWave,
  ): OrchestrationWave {
    executor
      .insert(branchOrchestrationWaves)
      .values({
        id: wave.id,
        projectId: wave.projectId,
        title: wave.title,
        parentBranch: wave.parentBranch,
        baseCommit: wave.baseCommit,
        checkpointCommit: wave.checkpointCommit ?? null,
        designDocPath: wave.designDocPath ?? null,
        coordinatorSessionId: wave.coordinatorSessionId ?? null,
        status: wave.status,
        createdAt: wave.createdAt,
        updatedAt: wave.updatedAt,
      })
      .run();
    return wave;
  }

  function createWave(wave: OrchestrationWave): OrchestrationWave {
    return insertWaveRow(db, wave);
  }

  function createWaveWithTasks(
    wave: OrchestrationWave,
    tasks: readonly BranchTaskCard[],
  ): { wave: OrchestrationWave; tasks: BranchTaskCard[] } {
    return db.transaction(
      (tx) => {
        insertWaveRow(tx, wave);
        const saved: BranchTaskCard[] = [];
        for (const task of tasks) {
          saved.push(upsertTaskWithExecutor(tx, task));
        }
        return { wave, tasks: saved };
      },
      { behavior: 'immediate' },
    );
  }

  function getWave(projectId: string, waveId: string): OrchestrationWave | undefined {
    const row = db
      .select()
      .from(branchOrchestrationWaves)
      .where(
        and(
          eq(branchOrchestrationWaves.projectId, projectId),
          eq(branchOrchestrationWaves.id, waveId),
        ),
      )
      .get();
    return row ? mapWave(row) : undefined;
  }

  function listWavesByProject(projectId: string): OrchestrationWave[] {
    return db
      .select()
      .from(branchOrchestrationWaves)
      .where(eq(branchOrchestrationWaves.projectId, projectId))
      .orderBy(desc(branchOrchestrationWaves.updatedAt), asc(branchOrchestrationWaves.id))
      .all()
      .map(mapWave);
  }

  function listActiveWaves(): OrchestrationWave[] {
    return db
      .select()
      .from(branchOrchestrationWaves)
      .where(ne(branchOrchestrationWaves.status, 'archived'))
      .orderBy(desc(branchOrchestrationWaves.updatedAt), asc(branchOrchestrationWaves.id))
      .all()
      .map(mapWave);
  }

  function updateWaveStatus(
    projectId: string,
    waveId: string,
    status: OrchestrationWaveStatus,
    updatedAt: string,
    checkpointCommit?: string | null,
    verifiedTaskIds?: readonly string[],
  ): boolean {
    if (verifiedTaskIds) {
      if (status !== 'merged' || !verifiedTaskIds.length) return false;
      return db.transaction(
        (tx) => {
          const wave = tx
            .update(branchOrchestrationWaves)
            .set({ status, updatedAt, checkpointCommit: null })
            .where(
              and(
                eq(branchOrchestrationWaves.projectId, projectId),
                eq(branchOrchestrationWaves.id, waveId),
              ),
            )
            .run();
          if (!wave.changes) return false;
          const tasks = tx
            .update(branchOrchestrationTasks)
            .set({ status: 'merged', updatedAt })
            .where(
              and(
                eq(branchOrchestrationTasks.waveId, waveId),
                eq(branchOrchestrationTasks.status, 'verified'),
                inArray(branchOrchestrationTasks.id, verifiedTaskIds),
              ),
            )
            .run();
          if (tasks.changes !== verifiedTaskIds.length)
            throw new AppError('BRANCH_MAIN_SYNC', '任务已变化，请核对 PR 后重试。', 409);
          return true;
        },
        { behavior: 'immediate' },
      );
    }
    const patch: Partial<typeof branchOrchestrationWaves.$inferInsert> = {
      status,
      updatedAt,
    };
    if (checkpointCommit !== undefined) {
      patch.checkpointCommit = checkpointCommit;
    }
    const result = db
      .update(branchOrchestrationWaves)
      .set(patch)
      .where(
        and(
          eq(branchOrchestrationWaves.projectId, projectId),
          eq(branchOrchestrationWaves.id, waveId),
        ),
      )
      .run();
    return result.changes > 0;
  }

  function updateWaveBaseCommit(
    projectId: string,
    waveId: string,
    baseCommit: string,
    updatedAt: string,
  ): boolean {
    const result = db
      .update(branchOrchestrationWaves)
      .set({ baseCommit, updatedAt })
      .where(
        and(
          eq(branchOrchestrationWaves.projectId, projectId),
          eq(branchOrchestrationWaves.id, waveId),
        ),
      )
      .run();
    return result.changes > 0;
  }

  function deleteWave(projectId: string, waveId: string): boolean {
    const result = db
      .delete(branchOrchestrationWaves)
      .where(
        and(
          eq(branchOrchestrationWaves.projectId, projectId),
          eq(branchOrchestrationWaves.id, waveId),
        ),
      )
      .run();
    return result.changes > 0;
  }

  function upsertTaskWithExecutor(
    executor: Pick<BetterSQLite3Database, 'select' | 'insert'>,
    task: BranchTaskCard,
  ): BranchTaskCard {
    const existing = executor
      .select({ id: branchOrchestrationTasks.id, waveId: branchOrchestrationTasks.waveId })
      .from(branchOrchestrationTasks)
      .where(eq(branchOrchestrationTasks.id, task.id))
      .get();

    if (existing && existing.waveId !== task.waveId) {
      throw new AppError(
        'BRANCH_TASK_WAVE_MISMATCH',
        `分支任务 ${task.id} 已归属波次 ${existing.waveId}，不可跨波次覆盖到 ${task.waveId}。`,
        409,
      );
    }

    const values = {
      id: task.id,
      waveId: task.waveId,
      ticketId: task.ticketId ?? null,
      title: task.title,
      branchName: task.branchName,
      baseCommit: task.baseCommit,
      executor: task.executor,
      status: task.status,
      exclusivePathsJson: JSON.stringify(task.exclusivePaths),
      sharedAppendPathsJson: JSON.stringify(task.sharedAppendPaths),
      verificationCommandsJson: JSON.stringify(task.verificationCommands),
      promptText: task.promptText,
      dependsOnTaskIdsJson: JSON.stringify(task.dependsOnTaskIds),
      localBindingJson: task.localBinding ? JSON.stringify(task.localBinding) : null,
      cloudBindingJson: task.cloudBinding ? JSON.stringify(task.cloudBinding) : null,
      pendingApprovalJson: task.pendingApproval ? JSON.stringify(task.pendingApproval) : null,
      gitStateJson: task.gitState ? JSON.stringify(task.gitState) : null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    };

    try {
      executor
        .insert(branchOrchestrationTasks)
        .values(values)
        .onConflictDoUpdate({
          target: branchOrchestrationTasks.id,
          set: {
            ticketId: values.ticketId,
            title: values.title,
            branchName: values.branchName,
            baseCommit: values.baseCommit,
            executor: values.executor,
            status: values.status,
            exclusivePathsJson: values.exclusivePathsJson,
            sharedAppendPathsJson: values.sharedAppendPathsJson,
            verificationCommandsJson: values.verificationCommandsJson,
            promptText: values.promptText,
            dependsOnTaskIdsJson: values.dependsOnTaskIdsJson,
            localBindingJson: values.localBindingJson,
            cloudBindingJson: values.cloudBindingJson,
            pendingApprovalJson: values.pendingApprovalJson,
            gitStateJson: values.gitStateJson,
            updatedAt: values.updatedAt,
          },
        })
        .run();
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError(
          'BRANCH_TASK_DUPLICATE_BRANCH',
          `波次 ${task.waveId} 中已存在分支 ${task.branchName} 对应的任务卡。`,
          409,
        );
      }
      throw error;
    }

    return task;
  }

  function upsertTask(task: BranchTaskCard): BranchTaskCard {
    return upsertTaskWithExecutor(db, task);
  }

  function listTasksByWave(waveId: string): BranchTaskCard[] {
    return db
      .select()
      .from(branchOrchestrationTasks)
      .where(eq(branchOrchestrationTasks.waveId, waveId))
      .orderBy(asc(branchOrchestrationTasks.createdAt), asc(branchOrchestrationTasks.id))
      .all()
      .map(mapTask);
  }

  function getTask(waveId: string, taskId: string): BranchTaskCard | undefined {
    const row = db
      .select()
      .from(branchOrchestrationTasks)
      .where(
        and(eq(branchOrchestrationTasks.waveId, waveId), eq(branchOrchestrationTasks.id, taskId)),
      )
      .get();
    return row ? mapTask(row) : undefined;
  }

  function updateTaskStatus(
    waveId: string,
    taskId: string,
    status: BranchTaskStatus,
    updatedAt: string,
  ): boolean {
    const result = db
      .update(branchOrchestrationTasks)
      .set({ status, updatedAt })
      .where(
        and(eq(branchOrchestrationTasks.waveId, waveId), eq(branchOrchestrationTasks.id, taskId)),
      )
      .run();
    return result.changes > 0;
  }

  function bindTaskTicket(
    waveId: string,
    taskId: string,
    ticketId: string | null,
    updatedAt: string,
  ): boolean {
    const result = db
      .update(branchOrchestrationTasks)
      .set({ ticketId, updatedAt })
      .where(
        and(eq(branchOrchestrationTasks.waveId, waveId), eq(branchOrchestrationTasks.id, taskId)),
      )
      .run();
    return result.changes > 0;
  }

  function deleteTask(waveId: string, taskId: string): boolean {
    const result = db
      .delete(branchOrchestrationTasks)
      .where(
        and(eq(branchOrchestrationTasks.waveId, waveId), eq(branchOrchestrationTasks.id, taskId)),
      )
      .run();
    return result.changes > 0;
  }

  function updateWaveCoordinatorSession(
    waveId: string,
    coordinatorSessionId: string | null,
    updatedAt: string,
  ): boolean {
    const result = db
      .update(branchOrchestrationWaves)
      .set({ coordinatorSessionId, updatedAt })
      .where(eq(branchOrchestrationWaves.id, waveId))
      .run();
    return result.changes > 0;
  }

  function mapEvent(row: typeof branchOrchestrationEvents.$inferSelect): WaveTimelineEvent {
    let payload: Record<string, unknown> | null = null;
    if (row.payloadJson) {
      try {
        const parsed: unknown = JSON.parse(row.payloadJson);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          payload = parsed as Record<string, unknown>;
        }
      } catch {
        payload = null;
      }
    }
    return {
      id: row.id,
      waveId: row.waveId,
      taskId: row.taskId ?? null,
      category: waveTimelineCategorySchema.parse(row.category),
      kind: row.kind,
      actor: waveTimelineActorSchema.parse(row.actor),
      title: row.title,
      summary: row.summary ?? null,
      commitSha: row.commitSha ?? null,
      logStreamId: row.logStreamId ?? null,
      sessionId: row.sessionId ?? null,
      payload,
      createdAt: row.createdAt,
    };
  }

  function appendEvent(input: {
    readonly waveId: string;
    readonly taskId?: string | null;
    readonly category: WaveTimelineCategory;
    readonly kind: string;
    readonly actor: WaveTimelineActor;
    readonly title: string;
    readonly summary?: string | null;
    readonly commitSha?: string | null;
    readonly logStreamId?: string | null;
    readonly sessionId?: string | null;
    readonly payload?: Record<string, unknown> | null;
    readonly createdAt: string;
  }): WaveTimelineEvent {
    const inserted = db
      .insert(branchOrchestrationEvents)
      .values({
        waveId: input.waveId,
        taskId: input.taskId ?? null,
        category: input.category,
        kind: input.kind,
        actor: input.actor,
        title: input.title,
        summary: input.summary ?? null,
        commitSha: input.commitSha ?? null,
        logStreamId: input.logStreamId ?? null,
        sessionId: input.sessionId ?? null,
        payloadJson: input.payload ? JSON.stringify(input.payload) : null,
        createdAt: input.createdAt,
      })
      .returning()
      .get();
    return mapEvent(inserted);
  }

  function listEventsByWave(
    waveId: string,
    options?: {
      readonly taskId?: string;
      readonly category?: WaveTimelineCategory;
      readonly beforeId?: number;
      readonly limit?: number;
    },
  ): {
    readonly events: WaveTimelineEvent[];
    readonly hasMore: boolean;
    readonly nextBeforeId: number | null;
  } {
    const limit = Math.max(1, Math.min(options?.limit ?? 100, 200));
    const conditions = [eq(branchOrchestrationEvents.waveId, waveId)];
    if (options?.taskId) {
      conditions.push(eq(branchOrchestrationEvents.taskId, options.taskId));
    }
    if (options?.category) {
      conditions.push(eq(branchOrchestrationEvents.category, options.category));
    }
    if (
      options?.beforeId !== undefined &&
      Number.isInteger(options.beforeId) &&
      options.beforeId > 0
    ) {
      conditions.push(lt(branchOrchestrationEvents.id, options.beforeId));
    }
    const rows = db
      .select()
      .from(branchOrchestrationEvents)
      .where(and(...conditions))
      .orderBy(desc(branchOrchestrationEvents.id))
      .limit(limit + 1)
      .all();
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const events = sliced.map(mapEvent);
    const lastEvent = events[events.length - 1];
    return {
      events,
      hasMore,
      nextBeforeId: hasMore && lastEvent ? lastEvent.id : null,
    };
  }

  return {
    createWave,
    createWaveWithTasks,
    getWave,
    listWavesByProject,
    listActiveWaves,
    updateWaveStatus,
    updateWaveBaseCommit,
    deleteWave,
    upsertTask,
    listTasksByWave,
    getTask,
    updateTaskStatus,
    bindTaskTicket,
    deleteTask,
    updateWaveCoordinatorSession,
    appendEvent,
    listEventsByWave,
  };
}

export type BranchOrchestrationRepository = ReturnType<typeof branchOrchestrationRepository>;
