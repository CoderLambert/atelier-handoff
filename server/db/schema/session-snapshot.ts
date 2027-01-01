/**
 * @file 描述会话快照读取的列与工具查询索引。
 * @implementation 映射既有 JSON 记录、派生归属与状态列和事件表以及 v38 按运行读取最近工具的索引，以及 v42 会话转录的窄授权列，实际 DDL 由版本化迁移负责。
 * @updated 2027-01-01T15:00:00+08:00
 */
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const recordColumns = () => ({ id: text('id').primaryKey(), data: text('data').notNull() });
const scopedColumns = () => ({ ...recordColumns(), sessionId: text('session_id') });

export const projects = sqliteTable('projects', recordColumns());
export const sessions = sqliteTable('sessions', {
  ...recordColumns(),
  transcriptProjectId: text('transcript_project_id'),
  transcriptCreatingFork: integer('transcript_creating_fork', { mode: 'boolean' }),
});
export const runs = sqliteTable('runs', { ...scopedColumns(), status: text('status') }, (table) => [
  uniqueIndex('runs_subagent_scope').on(table.id, table.sessionId),
]);
export const messages = sqliteTable('messages', scopedColumns());
const runScopedColumns = () => ({ ...scopedColumns(), runId: text('run_id') });
export const tools = sqliteTable(
  'tools',
  { ...runScopedColumns(), status: text('status') },
  (table) => [index('tools_run_order').on(table.runId)],
);
export const permissions = sqliteTable('permissions', {
  ...runScopedColumns(),
  status: text('status'),
});
export const artifacts = sqliteTable('artifacts', runScopedColumns());
export const attachments = sqliteTable('attachments', {
  ...scopedColumns(),
  visible: integer('snapshot_visible'),
});
export const events = sqliteTable('events', {
  id: integer('id').primaryKey(),
  runId: text('run_id').notNull(),
  sessionId: text('session_id').notNull(),
  seq: integer('seq').notNull(),
  type: text('type').notNull(),
  at: text('at').notNull(),
  payload: text('payload').notNull(),
});
