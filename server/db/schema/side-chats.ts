/**
 * @file 声明侧聊在 SQLite 中的持久字段与过滤索引。
 * @implementation 子会话删除级联来源元数据；父编号允许在转正后继续作为溯源保留。
 * @updated 2026-11-29T23:56:00+08:00
 */
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { SideChatInfo, SideChatMode } from '#shared/sessions/side-chat.js';
import { projects, sessions } from './session-snapshot.js';

export const sideChats = sqliteTable(
  'side_chats',
  {
    sessionId: text('session_id')
      .primaryKey()
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    parentSessionId: text('parent_session_id').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    mode: text('mode').$type<SideChatMode>().notNull(),
    createdAt: text('created_at').notNull(),
    anchorMessageId: text('anchor_message_id'),
    contextState: text('context_state').$type<SideChatInfo['contextState']>().notNull(),
    promoted: integer('promoted', { mode: 'boolean' }).notNull(),
    empty: integer('empty', { mode: 'boolean' }).notNull(),
    requestedAnchorMessageId: text('requested_anchor_message_id'),
    seed: text('seed', { mode: 'json' }).notNull(),
    routeKey: text('route_key'),
  },
  (table) => [
    index('side_chats_parent').on(
      table.parentSessionId,
      table.promoted,
      table.createdAt,
      table.sessionId,
    ),
    index('side_chats_visibility').on(table.promoted, table.sessionId),
    index('side_chats_project').on(table.projectId),
  ],
);
