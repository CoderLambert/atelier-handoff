/**
 * @file 项目内历史会话检索和来源复验契约。
 * @implementation 限制每批的来源和片段长度，读取与再次打开均需显式请求并绑定消息及版本。
 * @updated 2027-01-01T02:23:00+08:00
 */
import { z } from 'zod';
const id = z.string().min(1).max(160);
const cursor = z
  .strictObject({
    sessionId: z.string().max(160),
    before: z.int().positive().optional(),
    skip: z.int().min(1).max(100000).optional(),
  })
  .refine((c) => (c.sessionId ? !c.skip || c.before === 1 : !c.before && !!c.skip));
const identity = z.strictObject({
  messageId: id,
  sessionId: id,
  runId: id,
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/u),
});
const quote = z.strictObject({
  role: z.enum(['user', 'assistant']),
  excerpt: z.string().min(1).max(440),
});
const hit = identity.extend({
  ...quote.shape,
  title: z.string().max(180),
  createdAt: z.iso.datetime({ offset: true }),
  kind: z.enum(['decision', 'discussion', 'requirement']),
  context: z.array(quote).max(2),
});
export const historyQuerySchema = z.strictObject({
  confirmed: z.literal(true),
  query: z.string().trim().min(2).max(160),
  cursor: cursor.optional(),
});
export const historySourceSchema = identity.extend({ confirmed: z.literal(true) });
export const historyViewSchema = z.strictObject({
  hits: z.array(hit).max(12),
  next: cursor.nullable(),
  partial: z.boolean(),
});
export const historyVerifiedSchema = z.strictObject({ valid: z.literal(true) });
export type HistoryCursor = z.infer<typeof cursor>;
export type HistoryHit = z.infer<typeof hit>;
export type HistorySource = z.infer<typeof historySourceSchema>;
export type HistoryQuery = z.infer<typeof historyQuerySchema>;
export type HistoryView = z.infer<typeof historyViewSchema>;
