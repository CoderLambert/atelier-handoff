/**
 * @file 本轮项目记忆的可核验证据。
 * @implementation 区分宿主组装与 SDK 输入流消费，只存受限原因和版本指纹，不持久化记忆或触发词。
 * @updated 2027-01-01T01:04:00+08:00
 */
import { z } from 'zod';

export const projectMemoryPluginId = 'community.project-memory';
export const memoryRevisionSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const matchReasonSchema = z.enum(['always', 'triggers', 'relevant']);
export const omissionReasonSchema = z.enum([
  'manual',
  'unmatched',
  'exception',
  'budget',
  'paused',
]);
const decisionSchema = z.strictObject({
  revision: memoryRevisionSchema,
  reason: z.union([matchReasonSchema, omissionReasonSchema, z.literal('covered')]),
});

export const memoryTraceSchema = z.strictObject({
  status: z.enum([
    'checked',
    'paused',
    'disabled',
    'excluded',
    'unavailable',
    'legacy',
    'legacyBudget',
  ]),
  entries: z.array(decisionSchema).max(64),
  omitted: z.int().nonnegative(),
  sdkRead: z.boolean(),
});
export type MemoryTrace = z.infer<typeof memoryTraceSchema>;
