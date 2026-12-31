/**
 * @file 本轮项目及个人记忆的可核验证据。
 * @implementation 项目学习与个人默认分开记版本和选项顺序，不存正文。
 * @updated 2027-01-01T01:48:00+08:00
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

const preferenceTrace = z.strictObject({
  revision: z.int().nonnegative(),
  entries: z.array(z.strictObject({ reason: z.enum(['default', 'covered', 'exception']) })).max(7),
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
  personal: preferenceTrace.optional(),
  learned: preferenceTrace.optional(),
});
export type MemoryTrace = z.infer<typeof memoryTraceSchema>;
