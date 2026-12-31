/**
 * @file 定义子代理手动新建的 HTTP 预览、确认与写后回执。
 * @implementation 确认仅扩展 HTTP 预览，不改变聊天 DTO；保存须回送完整草稿、摘要与明确确认。
 * @updated 2026-12-31T22:20:00+08:00
 */
import { z } from 'zod';
import { draftPreviewSchema, draftRequestSchema } from './draft.js';

const confirmationId = z.uuid();
export const subagentCreationPreviewSchema = draftPreviewSchema.extend({
  confirmationId: confirmationId.optional(),
});
export const subagentApplyRequestSchema = z.strictObject({
  input: draftRequestSchema,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  confirmationId,
  confirmed: z.literal(true),
});
export const subagentApplyResponseSchema = z.strictObject({
  saved: z.literal(true),
  target: z.string(),
  reloaded: z.boolean(),
});
