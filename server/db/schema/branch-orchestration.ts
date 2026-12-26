/**
 * @file 定义并行分支编排波次与任务卡的 Drizzle 表结构。
 * @implementation 与 v32 SQLite STRICT 迁移逐列及索引一致，通过外键级联关联 projects 与 tickets。
 * @updated 2026-12-25T20:50:00-08:00
 */
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { projects, sessions } from './session-snapshot.js';
import { tickets } from './tickets.js';

export const branchOrchestrationWaves = sqliteTable(
  'branch_orchestration_waves',
  {
    id: text('id').primaryKey().notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    parentBranch: text('parent_branch').notNull(),
    baseCommit: text('base_commit').notNull(),
    checkpointCommit: text('checkpoint_commit'),
    designDocPath: text('design_doc_path'),
    coordinatorSessionId: text('coordinator_session_id').references(() => sessions.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_branch_waves_project_updated').on(table.projectId, table.updatedAt, table.id),
  ],
);

export const branchOrchestrationTasks = sqliteTable(
  'branch_orchestration_tasks',
  {
    id: text('id').primaryKey().notNull(),
    waveId: text('wave_id')
      .notNull()
      .references(() => branchOrchestrationWaves.id, { onDelete: 'cascade' }),
    ticketId: text('ticket_id').references(() => tickets.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    branchName: text('branch_name').notNull(),
    baseCommit: text('base_commit').notNull(),
    executor: text('executor').notNull(),
    status: text('status').notNull(),
    exclusivePathsJson: text('exclusive_paths_json').notNull(),
    sharedAppendPathsJson: text('shared_append_paths_json').notNull(),
    verificationCommandsJson: text('verification_commands_json').notNull(),
    promptText: text('prompt_text').notNull(),
    dependsOnTaskIdsJson: text('depends_on_task_ids_json').notNull(),
    localBindingJson: text('local_binding_json'),
    cloudBindingJson: text('cloud_binding_json'),
    pendingApprovalJson: text('pending_approval_json'),
    gitStateJson: text('git_state_json'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_branch_tasks_wave_branch').on(table.waveId, table.branchName),
    index('idx_branch_tasks_wave_status').on(table.waveId, table.status, table.id),
    index('idx_branch_tasks_ticket').on(table.ticketId),
  ],
);

export const branchOrchestrationEvents = sqliteTable(
  'branch_orchestration_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    waveId: text('wave_id')
      .notNull()
      .references(() => branchOrchestrationWaves.id, { onDelete: 'cascade' }),
    taskId: text('task_id').references(() => branchOrchestrationTasks.id, {
      onDelete: 'set null',
    }),
    category: text('category').notNull(),
    kind: text('kind').notNull(),
    actor: text('actor').notNull(),
    title: text('title').notNull(),
    summary: text('summary'),
    commitSha: text('commit_sha'),
    logStreamId: text('log_stream_id'),
    sessionId: text('session_id'),
    payloadJson: text('payload_json'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_branch_events_wave_id').on(table.waveId, table.id),
    index('idx_branch_events_wave_task_id').on(table.waveId, table.taskId, table.id),
  ],
);
