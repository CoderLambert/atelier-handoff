/**
 * @file 定义运行实例、工具调用、审批权限、交付物与运行事件的领域类型与 Schema。
 * @implementation 描述运行生命周期、显式点名身份快照、计划步骤、用量统计、工具调用与审批记录。
 * @updated 2027-01-02T00:57:40+08:00
 */
import { type CodexPreferences } from '#shared/sessions/interop/codex.js';
import { z } from 'zod';
import type { RunAdvisorSnapshot } from '../advisors/index.js';
import type { AgentRunInfo, Mode } from '../agents.js';
import type { UsedExtension } from '../extensions/extensions.js';
import type { AppConfig, PricingBasis, ResolvedContextWindow } from '../providers/models.js';
import type { RunScheduleMeta } from '../schedules.js';
import type { RunTranscript } from '../sessions/ordered-transcript.js';
import type { LivePlan, PlanProposal } from '../sessions/session-commands.js';
import type { QueuedSessionMessage } from '../sessions/types.js';
import type { MemoryTrace } from './memory.js';
import type { SubagentBindings } from '../subagents/schema.js';
import type { BashExecution } from './bash-execution.js';
import type { ContextUsage } from './context-usage.js';
import type { ApprovalMode } from './permission-tier.js';
import type { RunRequestTiming } from './request-timing.js';
import type { RunScope } from './scope.js';
import type { TaskPlanningPolicy } from './task-planning.js';
import type { WorkspaceFreeToolPolicy } from './tool-policy.js';

export const runStatuses = [
  'queued',
  'running',
  'awaiting_permission',
  'stopping',
  'completed',
  'stopped',
  'failed',
  'interrupted',
] as const;
export type RunStatus = (typeof runStatuses)[number];
export const activeStatuses: RunStatus[] = ['queued', 'running', 'awaiting_permission', 'stopping'];

export interface Step {
  id?: string;
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
  blockedBy?: string[];
  owner?: string;
}

export interface Usage {
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  reasoningTokens?: number | null;
  sdkEstimateUsd: number | null;
  costEstimateUsd: number | null;
  pricingBasis: PricingBasis;
  complete: boolean;
}

export interface Run {
  memoryDisabled?: true;
  memoryTrace?: MemoryTrace;
  purpose?: 'plan-proposal' | 'compact';
  sideChat?: { mode: 'discussion' | 'project' | 'promoted'; routeKey: string };
  literalInitialPrompt?: true;
  proposal?: PlanProposal;
  livePlan?: LivePlan;
  channelRouteRevision?: string;
  /** Final outward text bound to the original Telegram user message. Absent on legacy or unverified runs. */
  telegramReply?: { inputMessageId: string; text: string };
  taskPlanning?: TaskPlanningPolicy;
  transcript?: RunTranscript;
  workspacePath?: string;
  executor?: 'native-v1' | 'project-v1';
  approvalMode?: ApprovalMode;
  maxSearchChargeFen?: number;
  browserRevision?: string;
  inputScope?: string;
  subagentBindings?: SubagentBindings;
  id: string;
  sessionId: string;
  projectId: string | null;
  runScope?: RunScope;
  workspaceFreeToolPolicy?: WorkspaceFreeToolPolicy;
  prompt: string;
  status: RunStatus;
  mode: Mode;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  reason: string | null;
  error: string | null;
  retryOf: string | null;
  contextPaths: string[];
  attachmentIds: string[];
  plan: Step[];
  usage: Usage | null;
  contextUsage?: ContextUsage;
  resolvedContext?: ResolvedContextWindow;
  requestTiming?: RunRequestTiming;
  config: AppConfig & CodexPreferences;
  extensions?: UsedExtension[];
  agent?: AgentRunInfo;
  advisor?: RunAdvisorSnapshot;
  scheduleMeta?: RunScheduleMeta;
}

export type SendSessionMessageResult =
  | { run: Run; queuedMessage?: never }
  | { queuedMessage: QueuedSessionMessage; run?: never };

export interface ToolCall {
  transcriptOrder?: number;
  /** Promoted if the run closes before consuming the native call frame. */
  transcriptHookOrder?: number;
  id: string;
  runId: string;
  sessionId: string;
  subagentId?: string;
  name: string;
  inputSummary: string;
  /** Original command when the general input preview would truncate it. */
  command?: string;
  status: 'running' | 'awaiting_permission' | 'succeeded' | 'failed' | 'denied' | 'canceled';
  output: string;
  outputLength?: number;
  outputTruncated?: boolean;
  bashExecution?: BashExecution;
  /** Scope of the separately retained native Bash log. Sizes are UTF-8 bytes. */
  bashLog?: {
    status: 'complete' | 'partial' | 'unavailable' | 'receipt-only';
    bytes?: number;
    sourceBytes?: number;
  };
  startedAt: string;
  endedAt: string | null;
  permissionId?: string;
}

export interface Permission {
  id: string;
  runId: string;
  sessionId: string;
  subagentId?: string;
  toolCallId: string;
  kind: 'write' | 'edit' | 'delete' | 'command' | 'mcp' | 'browser';
  path: string | null;
  command: string | null;
  before: string | null;
  after: string | null;
  diff: string;
  baseFingerprint: string | null;
  version: string;
  status: 'pending' | 'allowed' | 'denied' | 'expired' | 'canceled';
  createdAt: string;
  expiresAt: string;
  reason: string;
  resolutionReason?: string;
  decisionSource?: 'automatic' | 'telegram';
}

export const artifactSchema = z.object({
  id: z.string(),
  runId: z.string(),
  sessionId: z.string(),
  projectId: z.string(),
  name: z.string(),
  mime: z.string(),
  size: z.number(),
  fingerprint: z.string(),
  availability: z.enum(['available', 'unavailable']),
  createdAt: z.string(),
});
export type Artifact = z.infer<typeof artifactSchema>;

export const runEventSchema = z.object({
  id: z.number(),
  runId: z.string(),
  sessionId: z.string(),
  seq: z.number(),
  type: z.string(),
  at: z.string(),
  payload: z.record(z.string(), z.unknown()),
});
export type RunEvent = z.infer<typeof runEventSchema>;
