/**
 * @file 从受影响的来源主键读取当前投影数据。
 * @implementation 复核原始行和会话归属，复用原有存储记录解码器。
 * @updated 2027-01-01T15:00:00+08:00
 */
import { and, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { TranscriptSource } from '#server/modules/sessions/transcript/changes-source.js';
import { decodeRecord, records } from '../mappers/session-records.js';
import {
  artifacts,
  attachments,
  messages,
  permissions,
  runs,
  sessions,
  tools,
} from '../schema/session-snapshot.js';
import { subagents } from '../schema/subagents.js';
import type { transcriptPendingSources } from '../schema/transcript-changes.js';
import { decodeSubagent } from './subagents.js';

const tables = { artifacts, attachments, messages, permissions, runs, sessions, tools };
type SourceKey = Pick<
  typeof transcriptPendingSources.$inferSelect,
  'sessionId' | 'sourceTable' | 'sourceId'
>;
export function transcriptRunExists(db: BetterSQLite3Database, runId: string, sessionId: string) {
  return Boolean(
    db
      .select({ id: runs.id })
      .from(runs)
      .where(and(eq(runs.id, runId), eq(runs.sessionId, sessionId)))
      .get(),
  );
}

export function readTranscriptSource(
  db: BetterSQLite3Database,
  key: SourceKey,
): TranscriptSource | undefined {
  const { sessionId, sourceId: id, sourceTable: table } = key;
  if (table === 'subagents') {
    const row = db
      .select()
      .from(subagents)
      .where(and(eq(subagents.id, id), eq(subagents.sessionId, sessionId)))
      .get();
    return row && { table, id, sessionId, data: decodeSubagent(row) };
  }

  const target = tables[table];
  const scope =
    table === 'sessions' ? eq(sessions.id, sessionId) : eq(tables[table].sessionId, sessionId);
  const row = db
    .select({ id: target.id, data: target.data })
    .from(target)
    .where(and(eq(target.id, id), scope))
    .get();
  return row && decodeTranscriptDocument(table, sessionId, row);
}

export function decodeTranscriptDocument(
  table: keyof typeof tables,
  sessionId: string,
  row: { id: string; data: string },
): TranscriptSource {
  const { id } = row;
  switch (table) {
    case 'sessions':
      return { table, id, sessionId, data: decodeRecord(records.sessions, row) };
    case 'runs':
      return { table, id, sessionId, data: decodeRecord(records.runs, row) };
    case 'messages':
      return { table, id, sessionId, data: decodeRecord(records.messages, row) };
    case 'tools':
      return { table, id, sessionId, data: decodeRecord(records.tools, row) };
    case 'permissions':
      return { table, id, sessionId, data: decodeRecord(records.permissions, row) };
    case 'artifacts':
      return { table, id, sessionId, data: decodeRecord(records.artifacts, row) };
    case 'attachments':
      return { table, id, sessionId, data: decodeRecord(records.attachments, row) };
  }
}
