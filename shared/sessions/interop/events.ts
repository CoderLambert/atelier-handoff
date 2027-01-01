/**
 * @file 定义会话输入、原生轮次的有序通知与审批回复。
 * @implementation 限制操作摘要与输出长度，将厂商消息和可选缓存计数归一为严格判别联合，按会话、运行、代次、轮次和请求标识定位回复。
 * @updated 2027-01-01T21:00:37+08:00
 */
import { z } from 'zod';
import { engineBindingSchema, identifier } from './binding.js';

const message = { messageId: identifier, text: z.string().min(1) };
export const engineInputSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('start'), ...message, model: identifier.optional() }),
  z.strictObject({ type: z.literal('steer'), ...message, turnId: identifier }),
]);

export const engineTurnSchema = engineBindingSchema
  .pick({ sessionId: true, generation: true })
  .extend({
    runId: identifier,
    turnId: identifier,
  });
// The same request ID may exist on both native and workbench approval channels.
const approvalRef = {
  requestId: identifier,
  itemId: identifier,
  origin: z.enum(['native', 'atelier']),
};
const tokenCount = z.int().nonnegative().nullable();
export const subagentStateSchema = z.strictObject({
  type: z.literal('subagent.state'),
  itemId: identifier,
  threadId: identifier,
  action: z.enum([
    'spawnAgent',
    'sendInput',
    'resumeAgent',
    'wait',
    'closeAgent',
    'sendMessage',
    'followupTask',
    'interruptAgent',
    'listAgents',
  ]),
  status: z.enum([
    'pendingInit',
    'running',
    'interrupted',
    'completed',
    'errored',
    'shutdown',
    'notFound',
  ]),
  message: z.string().max(2000).optional(),
});
const payload = z.discriminatedUnion('type', [
  subagentStateSchema,
  z.strictObject({ type: z.literal('started') }),
  z.strictObject({ type: z.literal('message.delta'), itemId: identifier, text: z.string() }),
  z.strictObject({
    type: z.literal('operation.started'),
    itemId: identifier,
    name: identifier,
    summary: z.string().max(3800).optional(),
  }),
  z.strictObject({
    type: z.literal('operation.finished'),
    output: z.string().max(128000).optional(),
    itemId: identifier,
    status: z.enum(['succeeded', 'failed', 'denied', 'canceled']),
  }),
  z.strictObject({
    type: z.literal('approval.request'),
    ...approvalRef,
    summary: z.string().min(1),
  }),
  z.strictObject({
    type: z.literal('usage'),
    inputTokens: tokenCount,
    outputTokens: tokenCount,
    cacheReadTokens: tokenCount.optional(),
    cacheCreationTokens: tokenCount.optional(),
    costUsd: z.number().nonnegative().nullable(),
  }),
  z.strictObject({ type: z.literal('warning'), message: z.string().min(1) }),
  z.strictObject({
    type: z.literal('finished'),
    status: z.enum(['completed', 'failed', 'stopped', 'interrupted']),
    reason: z.string().optional(),
  }),
]);

export const engineEventSchema = engineTurnSchema.extend({ seq: z.int().positive(), payload });
export const engineApprovalReplySchema = engineTurnSchema.extend({
  ...approvalRef,
  decision: z.enum(['allow', 'deny']),
});
