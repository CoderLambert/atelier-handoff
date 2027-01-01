/**
 * @file 定义会话快照提供的子任务记录。
 * @implementation 统一校验任务状态与可选角色身份快照，兼容无身份的历史记录；快照不代表授权。
 * @updated 2026-12-31T22:56:00+08:00
 */
import { z } from 'zod';

export const subagentSchema = z.object({
  id: z.string(),
  runId: z.string(),
  sessionId: z.string(),
  kind: z.enum(['explore', 'worker']),
  agentType: z.string().optional(),
  displayName: z.string().optional(),
  roleVersion: z.string().optional(),
  roleSource: z.string().optional(),
  title: z.string(),
  status: z.enum(['running', 'completed', 'failed', 'stopped', 'interrupted']),
  summary: z.string().nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
});
export type Subagent = z.infer<typeof subagentSchema>;
