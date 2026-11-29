/**
 * @file 持久化 Telegram 文本批次的成员、截止时间和控制围栏。
 * @implementation 首条回执持有调度状态；按本地序号阻止同一聊天越过尚未派发的批次。
 * @updated 2026-11-30T03:23:00+08:00
 */
import {
  and,
  asc,
  count,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
} from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { alias } from 'drizzle-orm/sqlite-core';
import { telegramUpdates as table, type TelegramRow } from '../schema/telegram.js';

const maxMembers = 8;
const earlier = alias(table, 'earlier_telegram_head');
const receivedHead = and(eq(table.state, 'received'), eq(table.id, table.batchId));
const receivedHeadInChat = (botId: string, chatId: string) =>
  and(receivedHead, eq(table.botId, botId), eq(table.chatId, chatId));

export interface TelegramBatchesRepository {
  openHead(botId: string, chatId: string): TelegramRow | undefined;
  members(headId: string): TelegramRow[];
  start(id: string, sessionId: string, dueAt: number, open: boolean): number;
  append(id: string, headId: string, sessionId: string, dueAt: number): number;
  sealChat(botId: string, chatId: string, now: number, holdUpdateId?: number): number;
  releaseControl(botId: string, chatId: string, updateId: number): number;
  closeIfDue(headId: string, now: number): TelegramRow | undefined;
  /** Includes future deadlines so the caller can schedule its next wake-up. */
  nextHead(botId: string): TelegramRow | undefined;
  retry(headId: string, dueAt: number): number;
  /** Close and pause received heads after restart without changing their deadlines. */
  recover(): number;
  retireHolds(botId: string): number;
  countBuffered(sessionId: string): number;
  reject(headId: string, code: string, notify: boolean): number;
  cancelRoute(chatId: string, routeRevision: string): number;
}

export function telegramBatchesRepository(db: BetterSQLite3Database): TelegramBatchesRepository {
  return {
    openHead(botId, chatId) {
      return db
        .select()
        .from(table)
        .where(
          and(
            receivedHeadInChat(botId, chatId),
            eq(table.batchOpen, true),
            isNull(table.batchControl),
          ),
        )
        .orderBy(asc(table.seq))
        .limit(1)
        .get();
    },
    members(headId) {
      return db
        .select()
        .from(table)
        .where(eq(table.batchId, headId))
        .orderBy(asc(table.seq))
        .limit(maxMembers)
        .all();
    },
    start(id, sessionId, dueAt, open) {
      return db
        .update(table)
        .set({ batchId: id, batchSessionId: sessionId, batchDueAt: dueAt, batchOpen: open })
        .where(and(eq(table.id, id), eq(table.state, 'received'), isNull(table.batchId)))
        .run().changes;
    },
    append(id, headId, sessionId, dueAt) {
      return db.transaction(
        (tx) => {
          const head = tx
            .select()
            .from(table)
            .where(
              and(
                eq(table.id, headId),
                receivedHead,
                eq(table.batchSessionId, sessionId),
                eq(table.batchOpen, true),
                isNull(table.batchControl),
              ),
            )
            .get();
          if (!head) return 0;
          const lastSlot = tx
            .select({ seq: table.seq })
            .from(table)
            .where(eq(table.batchId, headId))
            .orderBy(asc(table.seq))
            .limit(1)
            .offset(maxMembers - 1)
            .get();
          if (lastSlot) return 0;
          const incoming = tx.select().from(table).where(eq(table.id, id)).get();
          if (
            !incoming ||
            incoming.seq <= head.seq ||
            incoming.state !== 'received' ||
            incoming.batchId !== null ||
            incoming.botId !== head.botId ||
            incoming.chatId !== head.chatId ||
            incoming.privateChat !== head.privateChat ||
            incoming.senderId !== head.senderId ||
            incoming.bindingId !== head.bindingId ||
            incoming.routeRevision !== head.routeRevision
          )
            return 0;
          tx.update(table)
            .set({ batchId: headId, batchSessionId: sessionId, delivery: 'suppressed' })
            .where(eq(table.id, id))
            .run();
          tx.update(table).set({ batchDueAt: dueAt }).where(eq(table.id, headId)).run();
          return 1;
        },
        { behavior: 'immediate' },
      );
    },
    sealChat(botId, chatId, now, holdUpdateId) {
      const scope = receivedHeadInChat(botId, chatId);
      return db.transaction(
        (tx) => {
          tx.update(table)
            .set({ batchDueAt: now })
            .where(
              and(
                scope,
                eq(table.batchOpen, true),
                or(isNull(table.batchDueAt), gt(table.batchDueAt, now)),
              ),
            )
            .run();
          return tx
            .update(table)
            .set({ batchOpen: false, batchControl: holdUpdateId })
            .where(and(scope, holdUpdateId === undefined ? eq(table.batchOpen, true) : undefined))
            .run().changes;
        },
        { behavior: 'immediate' },
      );
    },
    releaseControl(botId, chatId, updateId) {
      return db
        .update(table)
        .set({ batchControl: null })
        .where(and(receivedHeadInChat(botId, chatId), eq(table.batchControl, updateId)))
        .run().changes;
    },
    closeIfDue(headId, now) {
      return db
        .update(table)
        .set({ batchOpen: false })
        .where(
          and(
            eq(table.id, headId),
            receivedHead,
            isNull(table.batchControl),
            lte(table.batchDueAt, now),
          ),
        )
        .returning()
        .get();
    },
    nextHead(botId) {
      return db
        .select()
        .from(table)
        .where(
          and(
            eq(table.botId, botId),
            receivedHead,
            isNull(table.batchControl),
            isNotNull(table.batchDueAt),
            notExists(
              db
                .select({ seq: earlier.seq })
                .from(earlier)
                .where(
                  and(
                    eq(earlier.botId, table.botId),
                    eq(earlier.chatId, table.chatId),
                    eq(earlier.state, 'received'),
                    eq(earlier.id, earlier.batchId),
                    lt(earlier.seq, table.seq),
                  ),
                ),
            ),
          ),
        )
        .orderBy(asc(table.batchDueAt), asc(table.seq))
        .limit(1)
        .get();
    },
    retry(headId, dueAt) {
      return db
        .update(table)
        .set({ batchDueAt: dueAt })
        .where(
          and(
            eq(table.id, headId),
            receivedHead,
            eq(table.batchOpen, false),
            lt(table.batchDueAt, dueAt),
          ),
        )
        .run().changes;
    },
    recover() {
      return db
        .update(table)
        .set({ batchPause: true, batchOpen: false, batchControl: null })
        .where(receivedHead)
        .run().changes;
    },
    retireHolds(botId) {
      return db
        .update(table)
        .set({ batchPause: true, batchOpen: false, batchControl: null })
        .where(and(receivedHead, eq(table.botId, botId), isNotNull(table.batchControl)))
        .run().changes;
    },
    countBuffered(sessionId) {
      return (
        db
          .select({ total: count() })
          .from(table)
          .where(and(eq(table.batchSessionId, sessionId), eq(table.state, 'received')))
          .get()?.total ?? 0
      );
    },
    reject(headId, code, notify) {
      return db.transaction(
        (tx) => {
          const head = tx
            .update(table)
            .set({
              state: notify ? 'outcome' : 'rejected',
              delivery: notify ? 'pending' : 'suppressed',
              batchOpen: false,
              batchControl: null,
              batchError: code,
              text: null,
            })
            // A permanent failure from in-flight work must not bypass a control fence.
            .where(
              and(
                eq(table.id, headId),
                receivedHead,
                notify ? isNull(table.batchControl) : undefined,
              ),
            )
            .run().changes;
          if (!head) return 0;
          tx.update(table)
            .set({ state: 'rejected', delivery: 'suppressed', text: null })
            .where(
              and(eq(table.batchId, headId), ne(table.id, headId), eq(table.state, 'received')),
            )
            .run();
          return 1;
        },
        { behavior: 'immediate' },
      );
    },
    cancelRoute(chatId, routeRevision) {
      return db
        .update(table)
        .set({
          state: 'rejected',
          delivery: 'suppressed',
          batchOpen: false,
          batchControl: null,
          batchError: 'CHANNEL_ROUTE_CHANGED',
          text: null,
        })
        .where(
          and(
            eq(table.chatId, chatId),
            eq(table.routeRevision, routeRevision),
            eq(table.state, 'received'),
            isNotNull(table.batchId),
          ),
        )
        .run().changes;
    },
  };
}
