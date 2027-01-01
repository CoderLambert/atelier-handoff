/**
 * @file 定义会话投影、修订日志与快照索引。
 * @implementation 使用独立条目位置和逐会话序号，位置按视图、轮次及消息寻址。记录可定位的用户提问索引位。
 * @updated 2027-01-01T13:42:28+08:00
 */
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type { TranscriptSourceTable } from '#server/modules/sessions/transcript/changes-source.js';
import type { TranscriptEntry } from '#shared/sessions/performance/projection.js';

export const transcriptState = sqliteTable('transcript_state', {
  sessionId: text('session_id').primaryKey().notNull(),
  generation: text('generation').notNull(),
  watermark: integer('watermark').notNull().default(0),
  retainedAfter: integer('retained_after').notNull().default(0),
  nextPosition: integer('next_position').notNull().default(1),
  authority: text('authority', { enum: ['unset', 'project', 'mixed', 'invalid'] })
    .notNull()
    .default('unset'),
  projectId: text('project_id'),
});

export const transcriptEntries = sqliteTable(
  'transcript_entries',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => transcriptState.sessionId, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    position: integer('position').notNull(),
    revision: integer('revision').notNull(),
    runId: text('run_id'),
    kind: text('kind').notNull().$type<TranscriptEntry['kind']>(),
    sourceTable: text('source_table').notNull().$type<TranscriptSourceTable>(),
    sourceId: text('source_id').notNull(),
    messageId: text('message_id'),
    activeControl: integer('active_control', { mode: 'boolean' }).notNull(),
    payload: text('payload').notNull(),
    fingerprint: text('fingerprint'),
    question: integer('question', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.id] }),
    uniqueIndex('transcript_entry_position').on(t.sessionId, t.position),
    index('transcript_entry_questions').on(t.sessionId, t.question, t.position),
    index('transcript_entry_run').on(t.sessionId, t.runId, t.position),
    index('transcript_entry_control').on(t.sessionId, t.activeControl, t.position),
    index('transcript_entry_run_control').on(t.sessionId, t.runId, t.activeControl, t.position),
    index('transcript_entry_message').on(t.sessionId, t.messageId, t.kind),
    index('transcript_entry_source').on(t.sessionId, t.sourceTable, t.sourceId, t.position),
  ],
);

export const transcriptChanges = sqliteTable(
  'transcript_changes',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => transcriptState.sessionId, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    payload: text('payload').notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.seq] })],
);

export const transcriptPendingSources = sqliteTable('transcript_pending_sources', {
  queueOrder: integer('queue_order').primaryKey(),
  sessionId: text('session_id').notNull(),
  sourceTable: text('source_table').notNull().$type<TranscriptSourceTable>(),
  sourceId: text('source_id').notNull(),
});
