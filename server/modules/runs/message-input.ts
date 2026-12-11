/**
 * @file 定义提交会话消息和持久队列意图的校验契约。
 * @implementation 共用请求 schema，记录排队时的授权指纹，并兼容旧队列记录中可选的执行器、Skill 范围和 Skill ID。
 * @updated 2026-11-30T14:25:00+08:00
 */
import { z } from 'zod';
import { channelQueueRouteSchema } from '#shared/channels/channels.js';
import { workspaceFreeToolPolicySchema } from '#shared/run/tool-policy.js';
import { runScopeSchema } from '#shared/run/scope.js';
import { composerTextLimit } from '#shared/sessions/message-quotes.js';
import { runScheduleMetaSchema } from '#shared/schedules.js';
import { approvalModeSchema, permissionTierSchema, reasoningEfforts } from '#shared/types.js';
import { extensionSelections } from '#server/infra/skills/extensions.js';
import { gatewayModelId } from '#server/modules/gateway/index.js';

export const executorSchema = z.enum(['native-v1', 'project-v1']);
export const sessionMessageInput = z.object({
  text: z.string().trim().min(1).max(composerTextLimit),
  purpose: z.enum(['plan-proposal', 'compact']).optional(),
  mode: z.enum(['readonly', 'edit']).default('readonly'),
  model: gatewayModelId.optional(),
  effort: z.enum(reasoningEfforts).optional(),
  approvalMode: approvalModeSchema.optional(),
  permissionTier: permissionTierSchema.optional(),
  executionPreference: executorSchema.optional(),
  maxSearchChargeFen: z.int().min(0).max(100_000).optional(),
  contextPaths: z.array(z.string().max(1000)).max(30).default([]),
  attachmentIds: z.array(z.string().uuid()).max(20).default([]),
  extensionSelections: extensionSelections.default([]),
  slashSelectionId: z.uuid().optional(),
  advisorId: z.string().min(1).max(100).optional(),
  idempotencyKey: z.string().uuid(),
  expectedPlanModeVersion: z.uuid().nullable().optional(),
  scheduleMeta: runScheduleMetaSchema.optional(),
});

export const scheduleDispatchSchema = z.strictObject({ taskId: z.uuid(), runRecordId: z.uuid() });

export const queuedIntent = z.object({
  request: sessionMessageInput,
  model: gatewayModelId,
  scope: z.string(),
  runScope: runScopeSchema.optional(),
  workspaceFreeToolPolicy: workspaceFreeToolPolicySchema.optional(),
  scheduleDispatch: scheduleDispatchSchema.optional(),
  executor: executorSchema.optional(),
  skillScope: z.string().optional(),
  skillIds: z.array(z.string().uuid()).optional(),
  sideChatRouteKey: z.string().optional(),
  channelRoute: channelQueueRouteSchema.optional(),
});

export type Executor = z.infer<typeof executorSchema>;
export type SessionMessageInput = z.infer<typeof sessionMessageInput>;

export type ScheduleDispatch = z.infer<typeof scheduleDispatchSchema>;
