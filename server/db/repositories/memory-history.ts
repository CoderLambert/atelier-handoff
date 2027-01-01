/**
 * @file 按当前项目授权分页读取可回忆的原消息。
 * @implementation 用项目引用组合索引和会话消息 rowid 倒序续读，在 SQLite 投影前截断超限读取，逐会话复核关联和删除状态。
 * @updated 2027-01-01T02:25:00+08:00
 */
import { and, desc, eq, exists, lt, notExists, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { HistoryCursor } from '#shared/memory/history.js';
import type { Message } from '#shared/types.js';
import { decodeRecord, records } from '../mappers/session-records.js';
import { projectSessionRefs as refs } from '../schema/project-session-refs.js';
import { sessionDeletionMembers as removed } from '../schema/session-deletion.js';
import { messages } from '../schema/session-snapshot.js';

const maxSessions = 16;
const maxMessages = 320;
const maxRowBytes = 64 * 1024;
const maxPageBytes = 2 * 1024 * 1024;
const position = sql<number>`rowid`;
const boundedData = sql<
  string | null
>`CASE WHEN octet_length(${messages.data}) <= ${maxRowBytes} THEN ${messages.data} END`;

function decode(row: { id: string; data: string | null }, sessionId: string): Message | undefined {
  if (row.data === null) return;
  try {
    const message = decodeRecord(records.messages, { id: row.id, data: row.data });
    if (message.sessionId === sessionId) return message;
  } catch {
    // Invalid snapshots never provide partial text or an origin.
  }
}

export function createMemoryHistoryRepository(db: BetterSQLite3Database) {
  const active = notExists(
    db.select({ id: removed.sessionId }).from(removed).where(eq(removed.sessionId, refs.sessionId)),
  );
  const columns = { sessionId: refs.sessionId, createdAt: refs.createdAt };
  function reference(projectId: string, sessionId: string) {
    return db
      .select(columns)
      .from(refs)
      .where(and(eq(refs.projectId, projectId), eq(refs.sessionId, sessionId), active));
  }
  function readable(projectId: string, sessionId: string) {
    return and(eq(messages.sessionId, sessionId), exists(reference(projectId, sessionId)));
  }
  function source(projectId: string, sessionId: string, messageId: string) {
    const row = db
      .select({ id: messages.id, data: boundedData })
      .from(messages)
      .where(and(eq(messages.id, messageId), readable(projectId, sessionId)))
      .get();
    return row && decode(row, sessionId);
  }

  function page(
    projectId: string,
    cursor: HistoryCursor | undefined,
    allowed: (sessionId: string) => boolean,
  ) {
    const found: Message[] = [];
    let partial = false;
    const result = (next: HistoryCursor | null) => ({ messages: found, next, partial });
    const anchor = cursor?.sessionId ? reference(projectId, cursor.sessionId).get() : undefined;
    if (cursor?.sessionId && !anchor) {
      partial = true;
      return result(null);
    }
    // Rowid 1 is the exclusive lower bound for messages created by Store.
    const resume = anchor && cursor?.before !== 1;
    const older = anchor
      ? sql`(${refs.createdAt}, ${refs.sessionId}) < (${anchor.createdAt}, ${anchor.sessionId})`
      : undefined;
    const sessions = db
      .select(columns)
      .from(refs)
      .where(and(eq(refs.projectId, projectId), active, older))
      .orderBy(desc(refs.createdAt), desc(refs.sessionId))
      .limit(maxSessions + (resume ? 0 : 1))
      .offset(cursor?.skip ?? 0)
      .all();
    if (anchor && resume) sessions.unshift(anchor);

    let remaining = maxMessages;
    let bytes = maxPageBytes;
    let publicAnchor = anchor?.sessionId ?? '';
    let skip = cursor?.skip ?? 0;
    function continueAfter() {
      if (skip > 100000) {
        partial = true;
        return result(null);
      }
      return result({
        sessionId: publicAnchor,
        ...(publicAnchor ? { before: 1 } : {}),
        ...(skip ? { skip } : {}),
      });
    }

    for (const [index, { sessionId }] of sessions.entries()) {
      if (index >= maxSessions || !remaining || bytes < maxRowBytes) return continueAfter();
      const continuing = resume && index === 0;
      if (!allowed(sessionId) || !reference(projectId, sessionId).get()) {
        if (!continuing) skip++;
        continue;
      }
      publicAnchor = sessionId;
      skip = 0;
      let before = continuing ? cursor?.before : undefined;
      const membership = readable(projectId, sessionId);
      while (true) {
        const where = and(membership, before === undefined ? undefined : lt(position, before));
        // Even a batch of all maximum-sized rows must fit before materialization.
        const limit = Math.min(remaining, Math.floor(bytes / maxRowBytes));
        if (!limit) {
          const more = db.select({ position }).from(messages).where(where).limit(1).get();
          if (more) return result({ sessionId, before });
          break;
        }
        const rows = db
          .select({ id: messages.id, position, data: boundedData })
          .from(messages)
          .where(where)
          .orderBy(desc(position))
          .limit(limit)
          .all();
        for (const row of rows) {
          remaining--;
          before = row.position;
          if (row.data !== null) bytes -= Buffer.byteLength(row.data);
          const message = decode(row, sessionId);
          if (message) found.push(message);
          else partial = true;
        }
        if (rows.length < limit) break;
      }
    }
    return result(null);
  }
  return { page, source };
}
