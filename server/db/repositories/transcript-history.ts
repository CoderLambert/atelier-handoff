/**
 * @file 读取按会话范围组织的历史条目与两侧可用位置。
 * @implementation 使用 Drizzle keyset 约束与覆盖索引，先定位消息及页边界，仅解码有界投影。按索引定位提问与跨页片段的父消息。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { and, asc, desc, eq, gt, inArray, isNull, lt } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { AppError } from '#shared/errors.js';
import { transcriptEntrySchema } from '#shared/sessions/performance/projection.js';
import type { Session } from '#shared/sessions/types.js';
import { sessionDeletionMembers } from '../schema/session-deletion.js';
import { sessions } from '../schema/session-snapshot.js';
import { transcriptEntries } from '../schema/transcript-changes.js';

type HistoryFilter = {
  sessionId: string;
  runId: string | undefined;
  view: 'timeline' | 'controls';
};
type HistoryDirection = 'before' | 'after';

const rows = transcriptEntries;

export function transcriptHistoryRepository(db: BetterSQLite3Database) {
  function scope(filter: HistoryFilter) {
    return and(
      eq(rows.sessionId, filter.sessionId),
      filter.runId === undefined ? undefined : eq(rows.runId, filter.runId),
      filter.view === 'controls' ? eq(rows.activeControl, true) : undefined,
    );
  }

  function boundary(direction: HistoryDirection, position: number | undefined) {
    if (position === undefined) return undefined;
    return direction === 'before' ? lt(rows.position, position) : gt(rows.position, position);
  }

  function selectPage(
    filter: HistoryFilter,
    direction: HistoryDirection,
    position: number | undefined,
    limit: number,
  ) {
    return db
      .select({ position: rows.position, payload: rows.payload })
      .from(rows)
      .where(and(scope(filter), boundary(direction, position)))
      .orderBy(direction === 'before' ? desc(rows.position) : asc(rows.position))
      .limit(limit);
  }

  function selectAnchor(filter: HistoryFilter, messageId: string) {
    return db
      .select({ position: rows.position, payload: rows.payload })
      .from(rows)
      .where(and(scope(filter), eq(rows.messageId, messageId)))
      .limit(1);
  }

  function decode(payload: string) {
    try {
      return transcriptEntrySchema.parse(JSON.parse(payload));
    } catch {
      throw new AppError('INVALID_STORED_RECORD', '会话投影记录格式异常。', 500);
    }
  }

  function candidate(row: { position: number; payload: string }) {
    return {
      position: row.position,
      bytes: Buffer.byteLength(row.payload),
      readEntry: () => decode(row.payload),
    };
  }

  function scopeSession(
    id: string,
  ): Pick<Session, 'id' | 'projectId' | 'creatingFork'> | undefined {
    const row = db
      .select({
        id: sessions.id,
        projectId: sessions.transcriptProjectId,
        creatingFork: sessions.transcriptCreatingFork,
      })
      .from(sessions)
      .leftJoin(sessionDeletionMembers, eq(sessionDeletionMembers.sessionId, sessions.id))
      .where(and(eq(sessions.id, id), isNull(sessionDeletionMembers.sessionId)))
      .get();
    if (!row) return undefined;
    return { ...row, creatingFork: row.creatingFork ? true : undefined };
  }

  return {
    scopeSession,
    activeRuns(sessionId: string) {
      return db
        .select({ payload: rows.payload })
        .from(rows)
        .where(
          and(eq(rows.sessionId, sessionId), eq(rows.activeControl, true), eq(rows.kind, 'run')),
        )
        .limit(96)
        .all()
        .map((row) => decode(row.payload));
    },
    companions(sessionId: string, ids: string[]) {
      if (!ids.length) return [];
      return db
        .select({ payload: rows.payload })
        .from(rows)
        .where(
          and(
            eq(rows.sessionId, sessionId),
            inArray(rows.messageId, ids),
            eq(rows.kind, 'message'),
          ),
        )
        .limit(640)
        .all()
        .map((row) => decode(row.payload));
    },
    questions(sessionId: string, before?: number) {
      const found = db
        .select({ position: rows.position, payload: rows.payload })
        .from(rows)
        .where(
          and(
            eq(rows.sessionId, sessionId),
            eq(rows.question, true),
            before === undefined ? undefined : lt(rows.position, before),
          ),
        )
        .orderBy(desc(rows.position))
        .limit(97)
        .all();
      const items = found
        .slice(0, 96)
        .map((row) => {
          const entry = decode(row.payload);
          if (entry.kind !== 'message' || entry.role !== 'user')
            throw new AppError('INVALID_STORED_RECORD', '提问记录格式异常。', 500);
          return {
            id: entry.messageId,
            text: (entry.text.format === 'inline' ? entry.text.text : entry.text.preview).slice(
              0,
              160,
            ),
            createdAt: entry.createdAt,
          };
        })
        .reverse();
      return { items, before: found.length > 96 ? found[95]?.position : null };
    },
    selectPage,
    selectAnchor,
    read(
      filter: HistoryFilter,
      direction: HistoryDirection,
      position: number | undefined,
      limit: number,
    ) {
      return selectPage(filter, direction, position, limit).all().map(candidate);
    },
    anchor(filter: HistoryFilter, messageId: string) {
      const row = selectAnchor(filter, messageId).get();
      return row ? candidate(row) : undefined;
    },
    hasMore(filter: HistoryFilter, direction: HistoryDirection, position: number) {
      return (
        db
          .select({ position: rows.position })
          .from(rows)
          .where(and(scope(filter), boundary(direction, position)))
          .limit(1)
          .get() !== undefined
      );
    },
  };
}
