/**
 * @file 定义 Telegram 持久接收及回复投递的本机协议。
 * @implementation 桌面提交最小信封、合批提示与控制边界，运行时解析归属。
 * @updated 2026-11-30T03:23:36+08:00
 */
import { z } from 'zod';
import { channelApprovalPreviewRequestSchema } from './channels.js';
import { uiLocaleSchema } from '../i18n/locale.js';
import { composerTextLimit } from '../sessions/message-quotes.js';

export const telegramBotId = z.string().regex(/^[1-9]\d{0,15}$/u);
const telegramChatId = z.string().regex(/^-?[1-9]\d{0,15}$/u);
const telegramMessageId = z.string().regex(/^[1-9]\d{0,15}$/u);
export const telegramTransportSchema = z.strictObject({
  botId: telegramBotId,
  generation: z.uuid(),
});
export const telegramOutboxRequestSchema = telegramTransportSchema.extend({
  locale: uiLocaleSchema.optional(),
});
const telegramControlUpdateSchema = telegramTransportSchema.extend({
  updateId: z
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER - 1),
});
export const telegramControlSchema = telegramControlUpdateSchema.extend({
  chatId: telegramChatId.optional(),
  hold: z.boolean().optional(),
});
export const telegramControlFinishSchema = telegramControlUpdateSchema.extend({
  chatId: telegramChatId,
});
export const telegramApprovalOfferSchema = channelApprovalPreviewRequestSchema.extend({
  sourceId: z.uuid(),
});
export const telegramApprovalClaimSchema = telegramTransportSchema.extend({
  sourceId: z.uuid(),
  permissionId: z.uuid(),
});
export const telegramEnvelopeSchema = z.strictObject({
  updateId: z
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER - 1),
  chatId: telegramChatId,
  senderId: telegramBotId,
  sourceMessageId: telegramMessageId,
  privateChat: z.boolean(),
  text: z.string().trim().min(1).max(composerTextLimit),
  batchable: z.boolean().optional(),
});
export const telegramIngressSchema = telegramTransportSchema.extend({
  envelope: telegramEnvelopeSchema,
});
export const telegramDeliveryRequestSchema = telegramTransportSchema.extend({
  id: z.uuid(),
  part: z.int().min(-1),
});
export const telegramDeliveryResultSchema = telegramDeliveryRequestSchema.extend({
  outcome: z.enum(['sent', 'retry', 'unknown', 'suppressed']),
  messageId: telegramMessageId.optional(),
  retryAfterMs: z.int().min(1000).max(3600000).optional(),
});
export const telegramDeliveryOfferSchema = z.strictObject({
  id: z.uuid(),
  chatId: telegramChatId,
  sourceMessageId: telegramMessageId.nullable(),
  part: z.int().min(-1),
  text: z.string().min(1),
});
export type TelegramEnvelope = z.infer<typeof telegramEnvelopeSchema>;
export type TelegramTransport = z.infer<typeof telegramTransportSchema>;
export type TelegramDeliveryRequest = z.infer<typeof telegramDeliveryRequestSchema>;
export type TelegramDeliveryResult = z.infer<typeof telegramDeliveryResultSchema>;
export type TelegramDeliveryOffer = z.infer<typeof telegramDeliveryOfferSchema>;
