/**
 * @file 使用 Drizzle 读写 JSON 文档表。
 * @implementation 以 id/data 主列实现文档读写，并按主键校验 Telegram 运行状态与回复源输入。
 * @updated 2026-11-30T02:21:28+08:00
 */
import { asc, eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import { AppError, runStatuses, type Table, type Tables } from '../../../shared/types.js';
import { decodeRecord } from '../mappers/session-records.js';

const documentTable = (name: string) =>
  sqliteTable(name, {
    id: text('id').primaryKey(),
    data: text('data').notNull(),
  });

type DocumentTable = ReturnType<typeof documentTable>;

const documentTables: Record<Table, DocumentTable> = {
  projects: documentTable('projects'),
  sessions: documentTable('sessions'),
  runs: documentTable('runs'),
  messages: documentTable('messages'),
  tools: documentTable('tools'),
  permissions: documentTable('permissions'),
  artifacts: documentTable('artifacts'),
  attachments: documentTable('attachments'),
  extensions: documentTable('extensions'),
  agents: documentTable('agents'),
  agentRevisions: documentTable('agentRevisions'),
};

const insertionOrder = asc(sql.identifier('rowid'));
const nonempty = z.string().min(1);
const telegramRunSchema = z.object({
  id: nonempty,
  sessionId: nonempty,
  channelRouteRevision: nonempty.optional().catch(undefined),
  status: z.enum(runStatuses),
  reason: z.string().nullable(),
  telegramReply: z
    .object({ inputMessageId: nonempty, text: z.string() })
    .optional()
    .catch(undefined),
});
const replyInputSchema = z.object({
  id: nonempty,
  sessionId: nonempty,
  runId: nonempty,
  role: z.literal('user'),
});

export function documentTablesRepository(db: BetterSQLite3Database) {
  return {
    findTelegramRun(runId: string) {
      const table = documentTables.runs;
      const row = db.select().from(table).where(eq(table.id, runId)).get();
      if (!row) return undefined;
      const run = decodeRecord(telegramRunSchema, row);
      return run.channelRouteRevision ? run : undefined;
    },
    hasTelegramReplyInput(sessionId: string, runId: string, inputMessageId: string): boolean {
      const table = documentTables.messages;
      const row = db.select().from(table).where(eq(table.id, inputMessageId)).get();
      if (!row) return false;
      const input = replyInputSchema.safeParse(JSON.parse(row.data));
      return (
        input.success &&
        input.data.id === row.id &&
        input.data.sessionId === sessionId &&
        input.data.runId === runId
      );
    },
    get<K extends Table>(table: K, id: string): Tables[K] {
      const target: DocumentTable = documentTables[table];
      const row = db.select({ data: target.data }).from(target).where(eq(target.id, id)).get();
      if (!row) throw new AppError('NOT_FOUND', '记录不存在或已删除。', 404);
      return JSON.parse(row.data) as Tables[K];
    },
    list<K extends Table>(table: K): Tables[K][] {
      const target: DocumentTable = documentTables[table];
      return db
        .select({ data: target.data })
        .from(target)
        .orderBy(insertionOrder)
        .all()
        .map((row) => JSON.parse(row.data) as Tables[K]);
    },
    put<K extends Table>(table: K, value: Tables[K]): Tables[K] {
      const target: DocumentTable = documentTables[table];
      const data = JSON.stringify(value);
      db.insert(target)
        .values({ id: value.id, data })
        .onConflictDoUpdate({ target: target.id, set: { data } })
        .run();
      return value;
    },
    delete(table: Table, id: string): void {
      const target: DocumentTable = documentTables[table];
      db.delete(target).where(eq(target.id, id)).run();
    },
  };
}
