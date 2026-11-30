/**
 * @file 声明项目工作台会话引用表在 SQLite 中的持久字段与索引。
 * @implementation 使用复合主键与双向级联外键维护项目与会话的多对多引用，避免在会话核心表内耦合业务归属。
 * @updated 2026-11-30T13:15:00+08:00
 */
import { index, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projects, sessions } from './session-snapshot.js';

export const projectSessionRefs = sqliteTable(
  'project_session_refs',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.sessionId] }),
    index('project_session_refs_session').on(table.sessionId),
    index('project_session_refs_project_created').on(
      table.projectId,
      table.createdAt,
      table.sessionId,
    ),
  ],
);
