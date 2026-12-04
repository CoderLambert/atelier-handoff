/**
 * @file 定义会话与侧边子对话删除流程的跨端契约与 Schema。
 * @implementation 使用 Zod 约束删除影响项、预览、确认参数及异步删除状态结构。
 * @updated 2026-12-04T04:08:00-06:00
 */
import { z } from 'zod';

export const sessionDeletionImpactSchema = z.strictObject({
  kind: z.enum(['blocker', 'detach', 'retain', 'delete']),
  code: z.string().min(1),
  sessionId: z.uuid(),
  referenceId: z.string().optional(),
  label: z.string().optional(),
  count: z.number().int().nonnegative().optional(),
});
export const sessionDeletionConfirmSchema = z.strictObject({ version: z.hash('sha256') });
export const sessionDeletionPreviewSchema = sessionDeletionConfirmSchema.extend({
  sessionIds: z.array(z.uuid()).min(1),
  impacts: z.array(sessionDeletionImpactSchema),
});
export const sessionDeletionStatusSchema = z.strictObject({
  operationId: z.uuid(),
  rootSessionId: z.uuid(),
  sessionIds: z.array(z.uuid()).min(1),
  state: z.enum(['pending', 'retrying', 'completed']),
});

export type SessionDeletionImpact = z.infer<typeof sessionDeletionImpactSchema>;
export type SessionDeletionPreview = z.infer<typeof sessionDeletionPreviewSchema>;
export type SessionDeletionStatus = z.infer<typeof sessionDeletionStatusSchema>;
