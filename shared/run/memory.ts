/**
 * @file 本轮项目及个人记忆的可核验证据。
 * @implementation 任务经验只保留来源标识，项目与个人偏好分开记版本和选项顺序。
 * @updated 2027-01-01T01:57:00+08:00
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
  experience: memoryRevisionSchema.optional(),
  personal: preferenceTrace.optional(),
  learned: preferenceTrace.optional(),
});
export type MemoryTrace = z.infer<typeof memoryTraceSchema>;
