/**
 * @file 定义用户侧协作目标、委派状态及回信摘要。
 * @implementation 仅允许查询来源会话和取消既有任务，委派与发信由可信运行工具发起。
 * @updated 2027-01-01T03:22:44+08:00
 */
import { z } from 'zod';
import { identifier } from './binding.js';

export const collaborationQuerySchema = z.strictObject({
  projectId: identifier,
  sessionId: identifier,
});
export const collaborationCancelSchema = collaborationQuerySchema.extend({ taskId: z.uuid() });
const engine = z.enum(['claude', 'codex']);
export const collaborationViewSchema = z.looseObject({
  available: z.boolean(),
  reason: z.enum(['disabled', 'unsupported', 'unavailable']).optional(),
  targets: z.array(z.looseObject({ sessionId: z.string(), engine, busy: z.boolean() })),
  tasks: z.array(
    z.looseObject({
      taskId: z.string(),
      targetSessionId: z.string(),
      engine,
      status: z.enum([
        'queued',
        'accepted',
        'running',
        'completed',
        'failed',
        'cancelled',
        'uncertain',
      ]),
      deadline: z.string(),
      summary: z.string(),
      replies: z.array(z.looseObject({ messageId: z.string(), summary: z.string() })),
    }),
  ),
});
export type CollaborationView = z.infer<typeof collaborationViewSchema>;
