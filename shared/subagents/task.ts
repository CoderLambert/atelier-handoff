/**
 * @file 定义专业任务的版本引用、调用来源和结果核验边界。
 * @implementation 严格区分请求与宿主回执；不接受权限覆盖，未派发无任务 ID，已核验需证据引用。
 * @updated 2026-12-31T21:38:00+08:00
 */
import { z } from 'zod';
import { subagentIdentitySchema } from './schema.js';

const id = z.string().trim().min(1).max(256);
const binding = z.strictObject({ projectId: id, invocationId: id, role: subagentIdentitySchema });
const origin = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('plan'), sessionId: id, stepId: id }),
  z.strictObject({ kind: z.literal('mention'), sessionId: id, messageId: id }),
  z.strictObject({ kind: z.literal('automatic'), sessionId: id, runId: id }),
  z.strictObject({ kind: z.literal('operation'), operationId: id, objectVersion: id }),
  z.strictObject({ kind: z.literal('session'), sessionId: id }),
]);
export const subagentTaskSchema = binding.extend({
  origin,
  goal: z.string().trim().min(1).max(20000),
  acceptance: z.array(z.string().trim().min(1).max(1000)).min(1).max(32),
});

const started = binding.extend({ taskId: id });
const summary = z.string().trim().min(1).max(20000);
const evidence = z.array(id).max(100);
// Host-only projection. A schema checks the shape, not the truth of a model's report.
export const subagentReceiptSchema = z.discriminatedUnion('state', [
  binding.extend({ state: z.literal('not_dispatched'), reason: summary }),
  started.extend({ state: z.enum(['failed', 'stopped', 'interrupted']), reason: summary }),
  started.extend({ state: z.literal('pending_review'), summary, evidence }),
  started.extend({ state: z.literal('verified'), summary, evidence: evidence.min(1) }),
]);
