/**
 * @file 定义主任务调度、子线程执行与恢复记录的契约。
 * @implementation 以同一 Schema 约束内存任务快照与持久化恢复，区分发送、执行器确认与未确认的消息。
 * @updated 2027-01-02T00:00:00+08:00
 */
import { z } from 'zod';
import { subagentIdentitySchema, subagentSlugSchema } from '#shared/subagents/schema.js';

export const maxTeamTasks = 128;

const identifier = z.string().trim().min(1).max(200);
const content = z.string().min(1).max(20_000);
const roleSchema = subagentIdentitySchema.extend({ slug: subagentSlugSchema });

export const teamSpawnSchema = z.object({
  id: identifier,
  name: z.string().trim().min(1).max(180),
  prompt: content,
  readOnly: z.boolean(),
  dependsOn: z.array(identifier).max(64).optional(),
  writes: z.array(z.string().min(1).max(1024)).max(64).optional(),
  role: roleSchema.optional(),
  model: identifier.optional(),
  effort: identifier.optional(),
});

export const teamMessageSchema = z.object({ id: identifier, text: content });
const messageReceiptSchema = teamMessageSchema.extend({
  turn: z.number().int().positive(),
  status: z.enum(['queued', 'delivering', 'acknowledged', 'undelivered', 'unconfirmed']),
});

export const teamTaskSchema = teamSpawnSchema.extend({
  status: z.enum(['queued', 'running', 'completed', 'failed', 'stopped', 'interrupted', 'blocked']),
  turn: z.number().int().positive(),
  attempt: z.number().int().nonnegative(),
  messages: z.array(messageReceiptSchema).max(64),
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().optional(),
  finishedAt: z.iso.datetime().optional(),
  nativeThreadId: identifier.optional(),
  result: z.string().optional(),
  error: z.string().optional(),
  retryable: z.boolean().optional(),
  closed: z.boolean().optional(),
});

export type TeamSpawn = z.infer<typeof teamSpawnSchema>;
export type TeamMessage = z.infer<typeof teamMessageSchema>;
export type TeamTask = z.infer<typeof teamTaskSchema>;

export interface TeamExecution {
  task: TeamTask;
  /** Follow-ups receive their own text while keeping the spawn prompt in the task snapshot. */
  prompt: string;
  inputMessageId?: string;
  signal: AbortSignal;
  onThread(nativeThreadId: string): void;
  receive(signal?: AbortSignal): Promise<TeamMessage | undefined>;
  acknowledge(messageId: string): void;
}

export interface TeamExecutionResult {
  status: 'completed' | 'failed' | 'interrupted';
  result?: string;
  error?: string;
  nativeThreadId?: string;
  retryable?: boolean;
}

export interface TeamSchedulerOptions {
  run(request: TeamExecution): Promise<TeamExecutionResult>;
  onChange?(task: TeamTask): void;
  archiveClosed?(task: TeamTask): void;
  readArchived?(id: string): TeamTask | undefined;
  restored?: readonly TeamTask[];
  concurrency?: number;
  queueLimit?: number;
  /** Omit for the scheduler default. Use null to disable the attempt deadline. */
  attemptTimeoutMs?: number | null;
  signal?: AbortSignal;
}
