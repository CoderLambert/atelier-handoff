/**
 * @file 按有限批次扫描并安装旧会话的历史源记录。
 * @implementation 继承消息先安装，各源表以 SQLite 原始 rowid 向前扫描，按创建时间合并，同刻条目优先使用轮次顺序。
 * @updated 2027-01-02T00:58:00+08:00
 */
import { asc, eq, gt, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { AppError } from '#shared/errors.js';
import type { TranscriptSource } from '#server/modules/sessions/transcript/changes-source.js';
import * as schema from '../schema/session-snapshot.js';
import { subagents } from '../schema/subagents.js';
import { decodeSubagent } from './subagents.js';
import { decodeTranscriptDocument } from './transcript-changes-source.js';

const batchSize = 32;
const rowNumber = sql.fromList([sql.identifier('rowid')]).mapWith(Number);
const regularTables = [
  'runs',
  'messages',
  'tools',
  'permissions',
  'artifacts',
  'attachments',
] as const;

function* batches<Row extends { rowNumber: number }>(read: (after: number) => Row[]) {
  let after = Number.MIN_SAFE_INTEGER;
  for (;;) {
    const rows = read(after);
    const last = rows.at(-1);
    if (!last) return;
    yield* rows;
    after = last.rowNumber;
  }
}

type MarkUnavailable = (sessionId: string) => void;

function decodeAvailable(
  sessionId: string,
  decode: () => TranscriptSource,
  markUnavailable: MarkUnavailable,
) {
  try {
    return decode();
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'INVALID_STORED_RECORD') throw error;
  }
  markUnavailable(sessionId);
  return undefined;
}

type SourceRow = { rowNumber: number; source: TranscriptSource };

function* documentRecords(
  db: BetterSQLite3Database,
  name: (typeof regularTables)[number],
  markUnavailable: MarkUnavailable,
): Generator<SourceRow> {
  const table = schema[name];
  for (const { id, data, sessionId, rowNumber: position } of batches((after) =>
    db
      .select({ id: table.id, data: table.data, sessionId: table.sessionId, rowNumber })
      .from(table)
      .where(gt(rowNumber, after))
      .orderBy(asc(rowNumber))
      .limit(batchSize)
      .all(),
  )) {
    if (!sessionId) continue;
    const source = decodeAvailable(
      sessionId,
      () => decodeTranscriptDocument(name, sessionId, { id, data }),
      markUnavailable,
    );
    if (source) yield { rowNumber: position, source };
  }
}

function* subagentRecords(
  db: BetterSQLite3Database,
  markUnavailable: MarkUnavailable,
): Generator<SourceRow> {
  for (const row of batches((after) =>
    db
      .select({
        rowNumber,
        id: subagents.id,
        sessionId: subagents.sessionId,
        runId: subagents.runId,
        kind: subagents.kind,
        status: subagents.status,
        title: subagents.title,
        summary: subagents.summary,
        startedAt: subagents.startedAt,
        endedAt: subagents.endedAt,
      })
      .from(subagents)
      .where(gt(rowNumber, after))
      .orderBy(asc(rowNumber))
      .limit(batchSize)
      .all(),
  )) {
    const source = decodeAvailable(
      row.sessionId,
      () => ({
        id: row.id,
        sessionId: row.sessionId,
        table: 'subagents',
        // v42 runs before the nullable identity columns are added in v43.
        data: decodeSubagent({
          ...row,
          agentType: null,
          displayName: null,
          roleVersion: null,
          roleSource: null,
        }),
      }),
      markUnavailable,
    );
    if (source) yield { rowNumber: row.rowNumber, source };
  }
}

function sourceTime(source: TranscriptSource) {
  return 'createdAt' in source.data ? source.data.createdAt : source.data.startedAt;
}

function compareSourceRows(db: BetterSQLite3Database) {
  const recentRunOrders = new Map<string, number>();
  function runOrder({ source, rowNumber: position }: SourceRow) {
    if (source.table === 'runs') return position;
    if (!('runId' in source.data)) return 0;
    const id = source.data.runId;
    const cached = recentRunOrders.get(id);
    if (cached !== undefined) return cached;
    const row = db.select({ rowNumber }).from(schema.runs).where(eq(schema.runs.id, id)).get();
    const oldest = recentRunOrders.keys().next().value;
    if (recentRunOrders.size >= 128 && oldest !== undefined) recentRunOrders.delete(oldest);
    const order = row?.rowNumber ?? 0;
    recentRunOrders.set(id, order);
    return order;
  }

  return (left: SourceRow, right: SourceRow) => {
    const a = sourceTime(left.source);
    const b = sourceTime(right.source);
    if (a !== b) return a < b ? -1 : 1;
    return (
      runOrder(left) - runOrder(right) ||
      Number(right.source.table === 'runs') - Number(left.source.table === 'runs') ||
      left.rowNumber - right.rowNumber
    );
  };
}

export function backfillTranscriptHistory(
  db: BetterSQLite3Database,
  install: (source: TranscriptSource) => void,
  markUnavailable: MarkUnavailable,
): void {
  for (const { id, data } of batches((after) =>
    db
      .select({ id: schema.sessions.id, data: schema.sessions.data, rowNumber })
      .from(schema.sessions)
      .where(gt(rowNumber, after))
      .orderBy(asc(rowNumber))
      .limit(batchSize)
      .all(),
  )) {
    const source = decodeAvailable(
      id,
      () => decodeTranscriptDocument('sessions', id, { id, data }),
      markUnavailable,
    );
    if (source) install(source);
  }

  const sources = [
    ...regularTables.map((name) => documentRecords(db, name, markUnavailable)),
    subagentRecords(db, markUnavailable),
  ];
  const compare = compareSourceRows(db);
  const pending = sources.map((stream) => ({ stream, head: stream.next() }));
  for (;;) {
    let selected: (typeof pending)[number] | undefined;
    for (const record of pending) {
      if (record.head.done) continue;
      if (!selected || compare(record.head.value, selected.head.value) < 0) selected = record;
    }
    if (!selected || selected.head.done) return;
    install(selected.head.value.source);
    selected.head = selected.stream.next();
  }
}
