/**
 * @file 定义原生引擎绑定、委派与收件箱表。
 * @implementation 委派保存双方代次，按来源消息去重，收件箱以自增序号分页并记录认领时间。
 * @updated 2027-01-01T02:32:42+08:00
 */
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { projects, sessions } from '../session-snapshot.js';

const session = (name: string) =>
  text(name)
    .notNull()
    .references(() => sessions.id, { onDelete: 'cascade' });
const project = () => text('project_id').references(() => projects.id, { onDelete: 'cascade' });

export const bindings = sqliteTable(
  'interop_bindings',
  {
    sessionId: session('session_id').primaryKey(),
    engine: text('engine').notNull(),
    profileId: text('profile_id').notNull().default(''),
    projectId: project(),
    worktreeId: text('worktree_id'),
    nativeSessionId: text('native_session_id'),
    generation: integer('generation').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [uniqueIndex('interop_native_owner').on(t.engine, t.profileId, t.nativeSessionId)],
);

export const tasks = sqliteTable(
  'interop_tasks',
  {
    taskId: text('task_id').primaryKey().notNull(),
    projectId: project().notNull(),
    parentRunId: text('parent_run_id').notNull(),
    sourceSessionId: session('source_session_id'),
    targetSessionId: session('target_session_id'),
    sourceGeneration: integer('source_generation').notNull(),
    targetGeneration: integer('target_generation').notNull(),
    status: text('status').notNull(),
    deadline: text('deadline').notNull(),
    resultRef: text('result_ref'),
    cancelReason: text('cancel_reason'),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('interop_tasks_parent').on(t.parentRunId, t.status, t.taskId),
    index('interop_tasks_target').on(t.targetSessionId, t.status, t.taskId),
  ],
);

export const messages = sqliteTable(
  'interop_messages',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    sourceSessionId: session('source_session_id'),
    messageId: text('message_id').notNull(),
    targetSessionId: session('target_session_id'),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.taskId, { onDelete: 'cascade' }),
    envelopeJson: text('envelope_json').notNull(),
    createdAt: text('created_at').notNull(),
    claimedAt: text('claimed_at'),
  },
  (t) => [
    uniqueIndex('interop_message_identity').on(t.sourceSessionId, t.messageId),
    index('interop_inbox').on(t.targetSessionId, t.seq),
    index('interop_task_messages').on(t.taskId, t.seq),
  ],
);
