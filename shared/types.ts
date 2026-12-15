/**
 * @file 定义工作台核心业务类型并重导出分域契约。
 * @implementation 描述项目、会话、运行、消息及核心记录表结构，并为交付物与运行事件提供可复用的响应 Schema。
 * @updated 2026-12-14T00:00:00+08:00
 */
import { z } from 'zod';
import type { TaskPlanningPolicy } from './run/task-planning.js';
import type { AgentProfile, AgentRevision, AgentRunInfo, Mode } from './agents.js';
import type { BashExecution } from './run/bash-execution.js';
import type { ContextUsage } from './run/context-usage.js';
import type { Extension, ExtensionSelection, UsedExtension } from './extensions/extensions.js';
import type { MessageQuote } from './sessions/message-quotes.js';
import type { ComposerReference } from './sessions/composer-references.js';
import type { AppConfig, ReasoningEffort, ResolvedContextWindow } from './providers/models.js';
import type { RunTranscript, TranscriptPart } from './sessions/ordered-transcript.js';
import type { RunRequestTiming } from './run/request-timing.js';
import type { RunScope } from './run/scope.js';
import type { ApprovalMode } from './run/permission-tier.js';
export * from './run/permission-tier.js';
import type { WorkspaceFreeToolPolicy } from './run/tool-policy.js';
import type { RunAdvisorSnapshot } from './advisors/index.js';
import type { RunScheduleMeta } from './schedules.js';
import type { LivePlan, PlanProposal, SessionPlanMode } from './sessions/session-commands.js';

export * from './errors.js';
export * from './providers/models.js';
export * from './extensions/extensions.js';
export * from './agents.js';
export * from './schedules.js';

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

export interface Project {
  desktopBrowser?: { enabled: boolean; revision: string };
  id: string;
  name: string;
  path: string;
  branch: string;
  available: boolean;
  createdAt: string;
}
export interface Draft {
  text: string;
  composerReferences?: ComposerReference[];
  messageQuotes?: MessageQuote[];
  contextPaths: string[];
  attachmentIds: string[];
  mode: Mode;
  approvalMode?: ApprovalMode;
  executionPreference?: 'native-v1' | 'project-v1';
  model?: string;
  effort?: ReasoningEffort;
  extensionSelections?: ExtensionSelection[];
  advisorId?: string;
}
export interface SessionForkOrigin {
  sourceSessionId: string;
  sourceMessageId: string;
  sourceTitle: string;
  kind?: 'rewind';
}
export interface Session {
  id: string;
  projectId: string | null;
  agentRevisionId?: string;
  fork?: SessionForkOrigin;
  inheritedMessages?: InheritedMessage[];
  creatingFork?: true;
  createdFromDraft?: true;
  origin?: 'schedule';
  planMode?: SessionPlanMode;
  title: string;
  status: 'active' | 'archived';
  sdkSessionId: string | null;
  sdkCostTotal?: number;
  sdkMode?: Mode;
  sdkConfigKey?: string;
  createdAt: string;
  updatedAt: string;
  draft: Draft;
}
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
  sdkEstimateUsd: number | null;
  costEstimateUsd: null;
  pricingBasis: 'unknown';
  complete: boolean;
}

export interface Run {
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
  config: AppConfig;
  extensions?: UsedExtension[];
  agent?: AgentRunInfo;
  advisor?: RunAdvisorSnapshot;
  scheduleMeta?: RunScheduleMeta;
}

export interface QueuedSessionMessage {
  id: string;
  text: string;
  createdAt: string;
  error: string | null;
  scopeChanged?: true;
  extensionStale?: true;
  extensions?: Run['extensions'];
  insertion?: 'live' | 'priority';
  delivery?: 'waiting' | 'sending' | 'unknown';
}

export interface SessionMessageQueue {
  items: QueuedSessionMessage[];
  paused: boolean;
}

export type SendSessionMessageResult =
  { run: Run; queuedMessage?: never } | { queuedMessage: QueuedSessionMessage; run?: never };

export interface Message {
  transcriptOrder?: number;
  transcriptParts?: TranscriptPart[];
  id: string;
  sessionId: string;
  runId: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  forkAnchor?: { sdkSessionId: string; messageId: string; configKey?: string };
}

export type InheritedMessage = Pick<Message, 'id' | 'role' | 'text' | 'createdAt'>;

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
export const maxImageAttachmentBytes = 5 * 1024 * 1024;
export type AttachmentImageMime = 'image/png' | 'image/jpeg';
export function attachmentImageMime(name: string): AttachmentImageMime | undefined {
  return /\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : undefined;
}
export interface Attachment {
  id: string;
  sessionId: string;
  name: string;
  mime: string;
  size: number;
  status: 'ready' | 'used';
  createdAt: string;
  removed?: boolean;
}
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
export interface Tables {
  projects: Project;
  sessions: Session;
  runs: Run;
  messages: Message;
  tools: ToolCall;
  permissions: Permission;
  artifacts: Artifact;
  attachments: Attachment;
  extensions: Extension;
  agents: AgentProfile;
  agentRevisions: AgentRevision;
}
export type Table = keyof Tables;
export const emptyDraft = (): Draft => ({
  text: '',
  contextPaths: [],
  attachmentIds: [],
  mode: 'readonly',
});
