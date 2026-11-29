/**
 * @file 定义实时方案评审的私有持久列。
 * @implementation 正文、调用身份和决定存放在运行快照之外，由运行外键管理生命周期。
 * @updated 2026-11-30T03:26:00+08:00
 */
import { foreignKey, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import { runs } from './session-snapshot.js';

export const livePlanReviews = sqliteTable(
  'live_plan_reviews',
  {
    revision: text('revision').primaryKey().notNull(),
    runId: text('run_id').notNull(),
    sessionId: text('session_id').notNull(),
    sdkSessionId: text('sdk_session_id').notNull(),
    toolUseId: text('tool_use_id').notNull(),
    workspaceBinding: text('workspace_binding').notNull(),
    text: text('text').notNull(),
    action: text('action', { enum: ['approve', 'revise', 'dismiss'] }),
    feedback: text('feedback'),
  },
  (columns) => [
    foreignKey({
      columns: [columns.runId, columns.sessionId],
      foreignColumns: [runs.id, runs.sessionId],
    }).onDelete('cascade'),
    unique().on(columns.runId, columns.sdkSessionId, columns.toolUseId),
  ],
);
