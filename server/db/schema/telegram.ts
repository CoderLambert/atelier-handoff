/**
 * @file 声明 Telegram 入站回执、文本批次与分片投递字段。
 * @implementation 以 Bot 和更新编号去重，按本地序号维护回执顺序；首条回执持有批次调度状态。
 * @updated 2026-11-30T12:00:00+08:00
 */
import { eq } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const telegramUpdates = sqliteTable(
  'telegram_updates',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    id: text('id').notNull().unique(),
    botId: text('bot_id').notNull(),
    updateId: integer('update_id').notNull(),
    chatId: text('chat_id').notNull(),
    senderId: text('sender_id'),
    sourceMessageId: text('source_message_id'),
    privateChat: integer('private_chat', { mode: 'boolean' }).notNull(),
    bindingId: text('binding_id'),
    routeRevision: text('route_revision'),
    digest: text('digest').notNull(),
    text: text('text'),
    state: text('state', {
      enum: ['received', 'ignored', 'rejected', 'queued', 'running', 'outcome'],
    })
      .notNull()
      .default('received'),
    queueId: text('queue_id'),
    runId: text('run_id'),
    delivery: text('delivery', { enum: ['pending', 'sending', 'sent', 'unknown', 'suppressed'] })
      .notNull()
      .default('pending'),
    nextPart: integer('next_part').notNull().default(0),
    messageId: text('message_id'),
    retryAt: integer('retry_at').notNull().default(0),
    acknowledgementUnknown: integer('acknowledgement_unknown', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: text('created_at').notNull(),
    batchId: text('batch_id'),
    batchSessionId: text('batch_session_id'),
    batchDueAt: integer('batch_due_at'),
    batchOpen: integer('batch_open', { mode: 'boolean' }).notNull().default(false),
    batchPause: integer('batch_pause', { mode: 'boolean' }).notNull().default(false),
    batchControl: integer('batch_control'),
    batchError: text('batch_error'),
  },
  (table) => [
    uniqueIndex('telegram_updates_bot_update').on(table.botId, table.updateId),
    index('telegram_updates_run').on(table.botId, table.runId),
    index('telegram_updates_tracking').on(table.botId, table.delivery, table.seq),
    index('telegram_updates_queue').on(table.queueId, table.state),
    index('telegram_updates_batch_members').on(table.batchId, table.seq),
    index('telegram_updates_batch_session').on(table.batchSessionId, table.state),
    index('telegram_updates_batch_due')
      .on(table.botId, table.state, table.batchControl, table.batchDueAt, table.seq)
      .where(eq(table.id, table.batchId)),
    index('telegram_updates_batch_chat')
      .on(table.botId, table.chatId, table.state, table.seq)
      .where(eq(table.id, table.batchId)),
    index('telegram_updates_batch_route').on(table.chatId, table.routeRevision, table.state),
  ],
);

export type TelegramRow = typeof telegramUpdates.$inferSelect;
