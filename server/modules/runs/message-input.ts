/**
 * @file 定义提交会话消息和持久队列意图的校验契约。
 * @implementation 共用消息和排队请求校验，保留本轮停用记忆与授权指纹，兼容旧记录缺省字段。
 * @updated 2027-01-01T19:34:27+08:00
 */
import { codexPreferencesSchema } from '#shared/sessions/interop/codex.js';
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
  memoryDisabled: z.literal(true).optional(),
  purpose: z.enum(['plan-proposal', 'compact']).optional(),
  mode: z.enum(['readonly', 'edit']).default('readonly'),
  model: gatewayModelId.optional(),
  ...codexPreferencesSchema.shape,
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
