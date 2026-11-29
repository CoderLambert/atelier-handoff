/**
 * @file 持久化 Telegram 更新回执与分片投递状态。
 * @implementation 对入站标识幂等插入，按本地序号页扫待投递项，并用状态及分片号保护写入。
 * @updated 2026-11-30T12:00:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lt, lte, or } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { pendingMessages } from '../schema/message-queue.js';
import { telegramUpdates as table } from '../schema/telegram.js';

export type TelegramRow = typeof table.$inferSelect;
export type TelegramAdmission = TelegramRow['state'];
export type TelegramEntry = Pick<
  TelegramRow,
  'botId' | 'updateId' | 'chatId' | 'privateChat' | 'digest'
> &
  Partial<
    Pick<
      TelegramRow,
      'senderId' | 'sourceMessageId' | 'bindingId' | 'routeRevision' | 'text' | 'createdAt'
    >
  > & { state?: 'received' | 'ignored' | 'rejected' };

export type TelegramDeliveryResult = {
  messageId?: string;
  final?: boolean;
  /** Omit for success; true if known not sent and retryable; false if delivery is unknown. */
  retryable?: boolean;
  retryAt?: number;
};

const trackedStates = ['queued', 'running', 'outcome'] as const;
const previousStates = {
  ignored: ['received'],
  rejected: ['received', 'queued'],
  queued: ['received'],
  running: ['received', 'queued'],
  outcome: ['received', 'queued', 'running'],
} as const satisfies Record<Exclude<TelegramAdmission, 'received'>, readonly TelegramAdmission[]>;

const sendingPart = (id: string, part: number) =>
  and(eq(table.id, id), eq(table.nextPart, part), eq(table.delivery, 'sending'));

export function telegramRepository(db: BetterSQLite3Database) {
  function find(botId: string, updateId: number): TelegramRow | undefined {
    return db
      .select()
      .from(table)
      .where(and(eq(table.botId, botId), eq(table.updateId, updateId)))
      .get();
  }

  return {
    /** Compose with queue/run writes in the caller's transaction. Compare the returned digest to detect conflicts. */
    admit(entry: TelegramEntry): TelegramRow {
      const suppressed = entry.state === 'ignored' || entry.state === 'rejected';
      const inserted = db
        .insert(table)
        .values({
          id: randomUUID(),
          botId: entry.botId,
          updateId: entry.updateId,
          chatId: entry.chatId,
          senderId: entry.senderId,
          sourceMessageId: entry.sourceMessageId,
          privateChat: entry.privateChat,
          bindingId: entry.bindingId,
          routeRevision: entry.routeRevision,
          digest: entry.digest,
          text: suppressed ? null : entry.text,
          state: entry.state,
          delivery: suppressed ? 'suppressed' : 'pending',
          createdAt: entry.createdAt ?? new Date().toISOString(),
        })
        .onConflictDoNothing({ target: [table.botId, table.updateId] })
        .returning()
        .get();
      const row = inserted ?? find(entry.botId, entry.updateId);
      if (!row) throw new Error('Telegram admission receipt missing after insert');
      return row;
    },

    find,
    pruneResolved(before: string) {
      return db
        .delete(table)
        .where(
          and(
            lt(table.createdAt, before),
            or(inArray(table.state, ['ignored', 'rejected']), eq(table.delivery, 'sent')),
          ),
        )
        .run().changes;
    },
    countQueued(sessionId: string) {
      return (
        db
          .select({ total: count() })
          .from(table)
          .innerJoin(pendingMessages, eq(pendingMessages.id, table.queueId))
          .where(
            and(
              eq(table.state, 'queued'),
              eq(pendingMessages.sessionId, sessionId),
              eq(pendingMessages.withdrawn, 0),
            ),
          )
          .get()?.total ?? 0
      );
    },
    findByRun(botId: string, runId: string) {
      return db
        .select()
        .from(table)
        .where(and(eq(table.botId, botId), eq(table.runId, runId)))
        .get();
    },
    countDeliveryUncertain(
      botId: string,
      chatId: string,
      bindingId: string,
      routeRevision: string,
    ) {
      return (
        db
          .select({ total: count() })
          .from(table)
          .where(
            and(
              eq(table.botId, botId),
              eq(table.chatId, chatId),
              eq(table.bindingId, bindingId),
              eq(table.routeRevision, routeRevision),
              or(eq(table.delivery, 'unknown'), eq(table.acknowledgementUnknown, true)),
            ),
          )
          .get()?.total ?? 0
      );
    },
    findById(id: string): TelegramRow | undefined {
      return db.select().from(table).where(eq(table.id, id)).get();
    },

    /** Links are write-once provenance. Omitted or null arguments leave existing links intact. */
    setAdmission(
      id: string,
      state: TelegramAdmission,
      queueId?: string | null,
      runId?: string | null,
    ): number {
      if (state === 'received') return 0;
      const suppressed = state === 'ignored' || state === 'rejected';
      if (suppressed && (queueId != null || runId != null)) return 0;
      return db
        .update(table)
        .set({
          state,
          queueId: queueId ?? undefined,
          runId: runId ?? undefined,
          ...(suppressed ? { text: null, delivery: 'suppressed' } : { text: null }),
        })
        .where(
          and(
            eq(table.id, id),
            inArray(table.state, previousStates[state]),
            queueId != null
              ? or(isNull(table.queueId), eq(table.queueId, queueId))
              : state === 'queued'
                ? isNotNull(table.queueId)
                : undefined,
            runId != null
              ? or(isNull(table.runId), eq(table.runId, runId))
              : state === 'running'
                ? isNotNull(table.runId)
                : undefined,
          ),
        )
        .run().changes;
    },

    /** Pass the last seq from the prior page; start again at zero on a new sweep. */
    listTracked(botId: string, limit: number, afterSeq = 0): TelegramRow[] {
      if (
        !Number.isSafeInteger(limit) ||
        limit < 0 ||
        !Number.isSafeInteger(afterSeq) ||
        afterSeq < 0
      )
        throw new RangeError('Invalid Telegram tracking page');
      if (limit === 0) return [];
      return db
        .select()
        .from(table)
        .where(
          and(
            eq(table.botId, botId),
            eq(table.delivery, 'pending'),
            inArray(table.state, trackedStates),
            gt(table.seq, afterSeq),
            lte(table.retryAt, Date.now()),
          ),
        )
        .orderBy(asc(table.seq))
        .limit(limit)
        .all();
    },

    settleUncertainAcknowledgement(id: string, expectedDelivery: 'sending' | 'unknown') {
      return db
        .update(table)
        .set({ delivery: 'pending', acknowledgementUnknown: true, nextPart: 1, retryAt: 0 })
        .where(
          and(
            eq(table.id, id),
            eq(table.nextPart, 0),
            eq(table.delivery, expectedDelivery),
            inArray(table.state, ['queued', 'running']),
          ),
        )
        .run().changes;
    },

    claimDelivery(id: string, expectedPart: number): number {
      return db
        .update(table)
        .set({ delivery: 'sending', retryAt: Date.now() + 60_000 })
        .where(
          and(
            eq(table.id, id),
            eq(table.nextPart, expectedPart),
            eq(table.delivery, 'pending'),
            lte(table.retryAt, Date.now()),
            inArray(table.state, trackedStates),
          ),
        )
        .run().changes;
    },

    /** The caller serializes attempts for a part and retries only when the prior API call is known not to have sent. */
    finishDelivery(id: string, expectedPart: number, result: TelegramDeliveryResult): number {
      return db
        .update(table)
        .set(
          result.retryable !== undefined
            ? { delivery: result.retryable ? 'pending' : 'unknown', retryAt: result.retryAt ?? 0 }
            : {
                delivery: result.final ? 'sent' : 'pending',
                nextPart: expectedPart + 1,
                messageId: result.messageId,
                retryAt: 0,
              },
        )
        .where(sendingPart(id, expectedPart))
        .run().changes;
    },

    /** Suppress a sending claim only if the owner knows that part was not sent. */
    suppressDelivery(
      id: string,
      expectedPart: number,
      expectedDelivery: 'pending' | 'sending' = 'pending',
    ): number {
      return db
        .update(table)
        .set({ delivery: 'suppressed' })
        .where(
          and(
            eq(table.id, id),
            eq(table.nextPart, expectedPart),
            eq(table.delivery, expectedDelivery),
          ),
        )
        .run().changes;
    },

    expireSending(botId: string, now: number) {
      const acknowledgement = db
        .update(table)
        .set({ delivery: 'pending', acknowledgementUnknown: true, nextPart: 1, retryAt: 0 })
        .where(
          and(
            eq(table.botId, botId),
            eq(table.nextPart, 0),
            eq(table.delivery, 'sending'),
            lte(table.retryAt, now),
            inArray(table.state, ['queued', 'running']),
          ),
        )
        .run().changes;
      return (
        acknowledgement +
        db
          .update(table)
          .set({ delivery: 'unknown' })
          .where(
            and(eq(table.botId, botId), eq(table.delivery, 'sending'), lte(table.retryAt, now)),
          )
          .run().changes
      );
    },

    /** Use before starting a sender, never while a live sender for this bot could still complete. */
    recoverSending(botId?: string): number {
      const scope = botId === undefined ? undefined : eq(table.botId, botId);
      const acknowledgement = db
        .update(table)
        .set({ delivery: 'pending', acknowledgementUnknown: true, nextPart: 1, retryAt: 0 })
        .where(
          and(
            scope,
            eq(table.nextPart, 0),
            eq(table.delivery, 'sending'),
            inArray(table.state, ['queued', 'running']),
          ),
        )
        .run().changes;
      return (
        acknowledgement +
        db
          .update(table)
          .set({ delivery: 'unknown' })
          .where(
            and(
              botId === undefined ? undefined : eq(table.botId, botId),
              eq(table.delivery, 'sending'),
            ),
          )
          .run().changes
      );
    },
  };
}
