import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const sessionDeletions = sqliteTable('session_deletions', {
  id: text('id').primaryKey().notNull(),
  rootSessionId: text('root_session_id').notNull().unique(),
  requestParentSessionId: text('request_parent_session_id'),
  version: text('version').notNull(),
  requestedAt: text('requested_at').notNull(),
  retryAt: text('retry_at').notNull(),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  completedAt: text('completed_at'),
});

export const sessionDeletionMembers = sqliteTable('session_deletion_members', {
  sessionId: text('session_id').primaryKey().notNull(),
  operationId: text('operation_id')
    .notNull()
    .references(() => sessionDeletions.id, { onDelete: 'cascade' }),
  parentSessionId: text('parent_session_id'),
});
