/**
 * @file 提供前端 API 响应中核心领域记录（Project、Attachment、Run、Page）的结构化校验 Schema。
 * @implementation 按运行快照校验原生 Codex 模型偏好与可选记忆证据，不对旧记录追加默认权限。
 * @updated 2027-01-01T19:34:49+08:00
 */
import { codexPreferencesSchema } from '@shared/sessions/interop/codex';
import { z } from 'zod';
import { runAdvisorSnapshotSchema } from '@shared/advisors/index';
import { agentRunInfoSchema, modeSchema } from '@shared/agents';
import { usedExtensionSchema } from '@shared/extensions/extensions';
import {
  appConfigSchema,
  contextWindowSources,
  type ResolvedContextWindow,
} from '@shared/providers/models';
import { memoryTraceSchema } from '@shared/run/memory';
import type { ContextUsage } from '@shared/run/context-usage';
import { approvalModeSchema } from '@shared/run/permission-tier';
import type { RunRequestTiming } from '@shared/run/request-timing';
import type { RunScope } from '@shared/run/scope';
import type { TaskPlanningPolicy } from '@shared/run/task-planning';
import { workspaceFreeToolPolicySchema } from '@shared/run/tool-policy';
import { scheduleRunTriggerKindSchema, type RunScheduleMeta } from '@shared/schedules';
import type { RunTranscript } from '@shared/sessions/ordered-transcript';
import type { LivePlan, PlanProposal } from '@shared/sessions/session-commands';
import type { Attachment, Project, Run, RunStatus, Step, Usage } from '@shared/types';
import type { Page } from './types';

export function pageSchema<T>(itemSchema: z.ZodType<T>): z.ZodType<Page<T>> {
  return z.object({
    items: z.array(itemSchema),
    total: z.number(),
    nextOffset: z.number().nullable(),
  });
}

export const runStatusSchema: z.ZodType<RunStatus> = z.enum([
  'queued',
  'running',
  'awaiting_permission',
  'stopping',
  'completed',
  'stopped',
  'failed',
  'interrupted',
]);

export const projectSchema: z.ZodType<Project> = z.looseObject({
  desktopBrowser: z.object({ enabled: z.boolean(), revision: z.string() }).optional(),
  id: z.string(),
  name: z.string(),
  path: z.string(),
  branch: z.string(),
  available: z.boolean(),
  createdAt: z.string(),
});
export const projectResponseSchema = z.object({ project: projectSchema });

export const attachmentSchema: z.ZodType<Attachment> = z.looseObject({
  id: z.string(),
  sessionId: z.string(),
  name: z.string(),
  mime: z.string(),
  size: z.number(),
  status: z.enum(['ready', 'used']),
  createdAt: z.string(),
  removed: z.boolean().optional(),
});
export const attachmentResponseSchema = z.object({ attachment: attachmentSchema });

export const stepSchema: z.ZodType<Step> = z.object({
  id: z.string().optional(),
  content: z.string(),
  status: z.enum(['pending', 'in_progress', 'completed']),
  blockedBy: z.array(z.string()).optional(),
  owner: z.string().optional(),
});

export const usageSchema: z.ZodType<Usage> = z.object({
  model: z.string(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
  cacheReadTokens: z.number().nullable(),
  cacheCreationTokens: z.number().nullable(),
  reasoningTokens: z.number().nullable().optional(),
  sdkEstimateUsd: z.number().nullable(),
  costEstimateUsd: z.number().nullable(),
  pricingBasis: z.enum(['unknown', 'models-dev', 'config']),
  complete: z.boolean(),
});

const planProposalWireSchema: z.ZodType<PlanProposal> = z.object({
  text: z.string(),
  revision: z.string(),
  state: z.enum(['review', 'cancelled', 'approved']),
});

const livePlanWireSchema: z.ZodType<LivePlan> = z.object({
  phase: z.enum(['planning', 'editing', 'ended']),
  revisions: z.array(
    z.object({
      revision: z.string(),
      title: z.string(),
      state: z.enum([
        'review',
        'approving',
        'approved',
        'revised',
        'dismissed',
        'expired',
        'interrupted',
      ]),
      createdAt: z.string(),
      decidedAt: z.string().optional(),
    }),
  ),
});

const taskPlanningPolicyWireSchema: z.ZodType<TaskPlanningPolicy> = z.object({
  mode: z.enum(['auto', 'on-request', 'off']),
  prompt: z.string().optional(),
  taskGraph: z.boolean().optional(),
});

const toolBlockedNoticeWireSchema = z.object({
  order: z.number(),
  at: z.string(),
  toolCallId: z.string(),
  toolName: z.string(),
  kind: z.literal('tool_blocked'),
});

const runTranscriptWireSchema: z.ZodType<RunTranscript> = z.object({
  version: z.literal(1),
  notices: z.array(
    z.discriminatedUnion('kind', [
      z.object({
        order: z.number(),
        at: z.string(),
        kind: z.literal('api_retry'),
        attempt: z.number(),
        maxRetries: z.number(),
      }),
      z.object({
        order: z.number(),
        at: z.string(),
        kind: z.literal('api_error'),
        code: z.string(),
      }),
      toolBlockedNoticeWireSchema,
      z.object({
        order: z.number(),
        at: z.string(),
        toolCallId: z.string(),
        toolName: z.string(),
        kind: z.literal('tool_preparing'),
        inputPreview: z.string().optional(),
      }),
      z.object({
        order: z.number(),
        at: z.string(),
        toolCallId: z.string(),
        toolName: z.string(),
        kind: z.literal('tool_interrupted'),
      }),
    ]),
  ),
  pendingDenials: z.array(toolBlockedNoticeWireSchema).optional(),
});

const runScopeWireSchema: z.ZodType<RunScope> = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('workspace'),
    projectId: z.string(),
    worktreeId: z.string().nullable().optional(),
  }),
  z.object({
    kind: z.literal('workspace_free'),
  }),
]);

const contextUsageWireSchema: z.ZodType<ContextUsage> = z.object({
  capturedAt: z.string(),
  sdkSessionId: z.string(),
  model: z.string(),
  usedTokens: z.number(),
  windowTokens: z.number(),
  categories: z.array(
    z.object({
      id: z.string().optional(),
      name: z.string(),
      kind: z.enum(['used', 'free', 'buffer', 'deferred']),
      tokens: z.number(),
    }),
  ),
  messageBreakdown: z
    .object({
      userMessageTokens: z.number(),
      assistantMessageTokens: z.number(),
      toolCallTokens: z.number(),
      toolResultTokens: z.number(),
      attachmentTokens: z.number(),
      redirectedContextTokens: z.number(),
      unattributedTokens: z.number(),
    })
    .optional(),
  requestUsage: z
    .object({
      inputTokens: z.number().nullable(),
      outputTokens: z.number().nullable(),
      cacheReadTokens: z.number().nullable(),
      cacheCreationTokens: z.number().nullable(),
    })
    .nullable(),
});

const resolvedContextWindowWireSchema: z.ZodType<ResolvedContextWindow> = z.object({
  contextWindow: z.number().optional(),
  autoCompactWindow: z.number(),
  source: z.enum(contextWindowSources),
});

const modelRequestTimingWireSchema = z.object({
  startedAt: z.number(),
  durationMs: z.number(),
  ttftMs: z.number().optional(),
  firstContentMs: z.number().optional(),
  attempts: z.number().optional(),
  statusCode: z.number().optional(),
  failed: z.boolean().optional(),
});

const sdkStreamTimingWireSchema = z.object({
  firstEventAt: z.number(),
  firstContentAfterEventMs: z.number().optional(),
  durationMs: z.number(),
  ttftMs: z.number().optional(),
  lastToolFinishedAt: z.number().optional(),
  scope: z.enum(['main', 'subagent']),
  outcome: z.enum(['complete', 'interrupted']),
});

const runRequestTimingWireSchema: z.ZodType<RunRequestTiming> = z.object({
  records: z.array(
    z.union([
      z.object({
        request: modelRequestTimingWireSchema,
        stream: sdkStreamTimingWireSchema.optional(),
      }),
      z.object({
        request: z.undefined().optional(),
        stream: sdkStreamTimingWireSchema,
      }),
    ]),
  ),
  omitted: z.number(),
});

const runScheduleMetaWireSchema: z.ZodType<RunScheduleMeta> = z.object({
  taskId: z.string(),
  taskName: z.string(),
  triggerKind: scheduleRunTriggerKindSchema,
  scheduledFor: z.string(),
  triggerSource: z.string().optional(),
  chainDepth: z.number().optional(),
  visitedTaskIds: z.array(z.string()).optional(),
});

export const runSchema: z.ZodType<Run> = z.looseObject({
  purpose: z.enum(['plan-proposal', 'compact']).optional(),
  sideChat: z
    .object({
      mode: z.enum(['discussion', 'project', 'promoted']),
      routeKey: z.string(),
    })
    .optional(),
  literalInitialPrompt: z.literal(true).optional(),
  proposal: planProposalWireSchema.optional(),
  livePlan: livePlanWireSchema.optional(),
  channelRouteRevision: z.string().optional(),
  telegramReply: z.object({ inputMessageId: z.string(), text: z.string() }).optional(),
  taskPlanning: taskPlanningPolicyWireSchema.optional(),
  transcript: runTranscriptWireSchema.optional(),
  workspacePath: z.string().optional(),
  executor: z.enum(['native-v1', 'project-v1']).optional(),
  approvalMode: approvalModeSchema.optional(),
  maxSearchChargeFen: z.number().optional(),
  browserRevision: z.string().optional(),
  inputScope: z.string().optional(),
  id: z.string(),
  sessionId: z.string(),
  projectId: z.string().nullable(),
  runScope: runScopeWireSchema.optional(),
  workspaceFreeToolPolicy: workspaceFreeToolPolicySchema.optional(),
  prompt: z.string(),
  status: runStatusSchema,
  mode: modeSchema,
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  reason: z.string().nullable(),
  error: z.string().nullable(),
  retryOf: z.string().nullable(),
  contextPaths: z.array(z.string()),
  attachmentIds: z.array(z.string()),
  plan: z.array(stepSchema),
  usage: usageSchema.nullable(),
  memoryDisabled: z.literal(true).optional().catch(undefined),
  memoryTrace: memoryTraceSchema.optional().catch(undefined),
  contextUsage: contextUsageWireSchema.optional().catch(undefined),
  resolvedContext: resolvedContextWindowWireSchema.optional().catch(undefined),
  requestTiming: runRequestTimingWireSchema.optional().catch(undefined),
  config: appConfigSchema.and(codexPreferencesSchema),
  extensions: z.array(usedExtensionSchema).optional(),
  agent: agentRunInfoSchema.optional(),
  advisor: runAdvisorSnapshotSchema.optional(),
  scheduleMeta: runScheduleMetaWireSchema.optional(),
});

export const runResponseSchema = z.object({ run: runSchema });
export const runsPageSchema = pageSchema(runSchema);
