/**
 * @file 声明 Telegram 入站回执与分片投递的持久字段。
 * @implementation 以 Bot 和更新编号去重，用本地序号分页，独立记录准入和发送状态。
 * @updated 2026-11-30T12:00:00+08:00
 */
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
  },
  (table) => [
    uniqueIndex('telegram_updates_bot_update').on(table.botId, table.updateId),
    index('telegram_updates_run').on(table.botId, table.runId),
    index('telegram_updates_tracking').on(table.botId, table.delivery, table.seq),
  ],
);
