/**
 * @file 声明待发送的会话授权失效信号。
 * @implementation 每个现存会话只保留一个待通知键，删除会话时级联清除。
 * @updated 2027-01-01T13:30:00+08:00
 */
import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { sessions } from './session-snapshot.js';

export const transcriptAuthorizationPending = sqliteTable('transcript_authorization_pending', {
  sessionId: text('session_id')
    .primaryKey()
    .notNull()
    .references(() => sessions.id, { onDelete: 'cascade' }),
});
