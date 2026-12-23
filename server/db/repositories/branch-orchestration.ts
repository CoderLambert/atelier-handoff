/**
 * @file 实现并行分支编排波次与任务卡的类型化 Drizzle SQLite 仓储。
 * @implementation 提供具名波次/任务读写、JSON 字段 Zod 校验还原与按波次/项目排序查询，零手工 SQL。
 * @updated 2026-12-23T01:10:00+08:00
 */
import { and, asc, desc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import {
  branchGitStateSchema,
  branchTaskStatusSchema,
  cloudApprovalRequestSchema,
  cloudBindingSchema,
  executorKindSchema,
  localBindingSchema,
  orchestrationWaveStatusSchema,
  type BranchTaskCard,
  type BranchTaskStatus,
  type OrchestrationWave,
  type OrchestrationWaveStatus,
} from '#shared/branch-orchestration/index.js';
import {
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

export function branchOrchestrationRepository(db: BetterSQLite3Database) {
  function createWave(wave: OrchestrationWave): OrchestrationWave {
    db.insert(branchOrchestrationWaves)
      .values({
        id: wave.id,
        projectId: wave.projectId,
        title: wave.title,
        parentBranch: wave.parentBranch,
        baseCommit: wave.baseCommit,
        checkpointCommit: wave.checkpointCommit ?? null,
        designDocPath: wave.designDocPath ?? null,
        status: wave.status,
        createdAt: wave.createdAt,
        updatedAt: wave.updatedAt,
      })
      .run();
    return wave;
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

  function updateWaveStatus(
    projectId: string,
    waveId: string,
    status: OrchestrationWaveStatus,
    updatedAt: string,
    checkpointCommit?: string | null,
  ): boolean {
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

  function upsertTask(task: BranchTaskCard): BranchTaskCard {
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
    db.insert(branchOrchestrationTasks)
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
    return task;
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

  return {
    createWave,
    getWave,
    listWavesByProject,
    updateWaveStatus,
    deleteWave,
    upsertTask,
    listTasksByWave,
    getTask,
    updateTaskStatus,
    bindTaskTicket,
    deleteTask,
  };
}

export type BranchOrchestrationRepository = ReturnType<typeof branchOrchestrationRepository>;
