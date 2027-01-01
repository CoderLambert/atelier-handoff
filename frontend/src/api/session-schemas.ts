/**
 * @file 提供前端 API 响应中会话、工作区、消息队列与快照的结构化校验 Schema。
 * @implementation 会话快照校验 Codex 分支来源，队列与草稿兼容原生权限、模式和点名引用。
 * @updated 2027-01-02T00:58:00+08:00
 */
import { codexPreferencesSchema, codexOriginSchema } from '@shared/sessions/interop/codex';
import { z } from 'zod';
import { installedExternalPluginSchema, pluginPreferencesSchema } from '@shared/plugins';
import { terminalCapabilitiesSchema } from '@shared/terminal';
import { agentSessionInfoSchema, modeSchema } from '@shared/agents';
import { usedExtensionSchema, type ExtensionSelection } from '@shared/extensions/extensions';
import {
  gitCheckoutMode,
  gitRetentionReason,
  gitWorktreeStateSchema,
  type GitSessionWorkspace,
} from '@shared/git/git-workbench';
import { reasoningEfforts } from '@shared/providers/models';
import type { BashExecution } from '@shared/run/bash-execution';
import { interopTargetSchema } from '@shared/sessions/interop/http';
import { approvalModeSchema } from '@shared/run/permission-tier';
import type { Subagent } from '@shared/run/subagents';
import type { ComposerReference } from '@shared/sessions/composer-references';
import { subagentBindingsSchema } from '@shared/subagents/schema';
import type { MessageQuote } from '@shared/sessions/message-quotes';
import type { TranscriptPart } from '@shared/sessions/ordered-transcript';
import { planModeSchema, type SessionPlanMode } from '@shared/sessions/session-commands';
import type {
  Artifact,
  Draft,
  InheritedMessage,
  Message,
  Permission,
  QueuedSessionMessage,
  RunEvent,
  SendSessionMessageResult,
  Session,
  SessionForkOrigin,
  SessionMessageQueue,
  ToolCall,
} from '@shared/types';
import { attachmentSchema, projectSchema, runSchema } from './schemas';
import { configInfoFields, type Bootstrap, type Snapshot } from './types';

const extensionSelectionWireSchema: z.ZodType<ExtensionSelection> = z.looseObject({
  id: z.string(),
  version: z.number(),
  tools: z.array(z.string()).optional(),
});

const messageQuoteWireSchema: z.ZodType<MessageQuote> = z.looseObject({
  id: z.string(),
  text: z.string(),
  sourceMessageId: z.string().optional(),
  file: z
    .looseObject({
      path: z.string(),
      startLine: z.number(),
      endLine: z.number(),
      version: z.enum(['worktree', 'index', 'head', 'commit', 'parent']),
      revision: z.string().optional(),
      checkout: z.string().optional(),
    })
    .optional(),
});

const composerReferenceWireSchema: z.ZodType<ComposerReference> = z.looseObject({
  kind: z.enum(['skill', 'command', 'file', 'quote', 'agent']),
  binding: subagentBindingsSchema.element.optional(),
  text: z.string(),
  start: z.number(),
  end: z.number(),
  id: z.string().optional(),
  version: z.number().optional(),
});

const draftWireSchema: z.ZodType<Draft> = z.looseObject({
  ...codexPreferencesSchema.shape,
  codexOrigin: codexOriginSchema.optional(),
  memoryPause: z.literal('turn').optional(),
  text: z.string(),
  composerReferences: z.array(composerReferenceWireSchema).optional(),
  messageQuotes: z.array(messageQuoteWireSchema).optional(),
  contextPaths: z.array(z.string()),
  attachmentIds: z.array(z.string()),
  mode: modeSchema,
  approvalMode: approvalModeSchema.optional(),
  executionPreference: z.enum(['native-v1', 'project-v1']).optional(),
  model: z.string().optional(),
  effort: z.enum(reasoningEfforts).optional(),
  extensionSelections: z.array(extensionSelectionWireSchema).optional(),
  advisorId: z.string().optional(),
});

const sessionForkOriginWireSchema: z.ZodType<SessionForkOrigin> = z.looseObject({
  sourceSessionId: z.string(),
  sourceMessageId: z.string(),
  sourceTitle: z.string(),
  kind: z.literal('rewind').optional(),
});

export const inheritedMessageSchema: z.ZodType<InheritedMessage> = z.looseObject({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
  createdAt: z.string(),
});

const sessionPlanModeWireSchema: z.ZodType<SessionPlanMode> = z.looseObject({
  mode: planModeSchema,
  pending: planModeSchema.optional(),
  version: z.string(),
});

export const sessionSchema: z.ZodType<Session> = z.looseObject({
  engine: interopTargetSchema.shape.engine.optional(),
  id: z.string(),
  projectId: z.string().nullable(),
  agentRevisionId: z.string().optional(),
  fork: sessionForkOriginWireSchema.optional(),
  inheritedMessages: z.array(inheritedMessageSchema).optional(),
  creatingFork: z.literal(true).optional(),
  createdFromDraft: z.literal(true).optional(),
  memoryDisabled: z.literal(true).optional(),
  origin: z.literal('schedule').optional(),
  planMode: sessionPlanModeWireSchema.optional(),
  title: z.string(),
  status: z.enum(['active', 'archived']),
  sdkSessionId: z.string().nullable(),
  sdkCostTotal: z.number().optional(),
  sdkMode: modeSchema.optional(),
  sdkConfigKey: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  draft: draftWireSchema,
});

export const gitSessionWorkspaceWireSchema: z.ZodType<GitSessionWorkspace> = z.looseObject({
  id: z.string(),
  path: z.string(),
  branch: z.string(),
  mode: gitCheckoutMode,
  state: gitWorktreeStateSchema,
  retained: gitRetentionReason.optional(),
  needsBranch: z.boolean().optional(),
  retainedPath: z.string().optional(),
});

export const sessionResponseSchema = z.object({ session: sessionSchema });

export const sessionWorkspaceResponseSchema = z.object({
  session: sessionSchema,
  workspace: gitSessionWorkspaceWireSchema,
});

export const queuedSessionMessageSchema: z.ZodType<QueuedSessionMessage> = z.looseObject({
  ...codexPreferencesSchema.shape,
  id: z.string(),
  text: z.string(),
  createdAt: z.string(),
  error: z.string().nullable(),
  scopeChanged: z.literal(true).optional(),
  extensionStale: z.literal(true).optional(),
  extensions: z.array(usedExtensionSchema).optional(),
  insertion: z.enum(['live', 'priority']).optional(),
  delivery: z.enum(['waiting', 'sending', 'unknown']).optional(),
});

export const sessionMessageQueueSchema: z.ZodType<SessionMessageQueue> = z.looseObject({
  items: z.array(queuedSessionMessageSchema),
  paused: z.boolean(),
});

export const sendSessionMessageResultSchema: z.ZodType<SendSessionMessageResult> = z.union([
  z.object({ run: runSchema }),
  z.object({ queuedMessage: queuedSessionMessageSchema }),
]);

export const decidePlanResponseSchema: z.ZodType<SendSessionMessageResult | { ok: true }> = z.union(
  [sendSessionMessageResultSchema, z.object({ ok: z.literal(true) })],
);

const transcriptPartWireSchema: z.ZodType<TranscriptPart> = z.looseObject({
  order: z.number(),
  at: z.string(),
  id: z.string(),
  kind: z.enum(['text', 'thinking']).optional(),
  start: z.number(),
  end: z.number(),
  thinking: z.string().optional(),
});

export const messageSchema: z.ZodType<Message> = z.looseObject({
  transcriptOrder: z.number().optional(),
  transcriptParts: z.array(transcriptPartWireSchema).optional(),
  id: z.string(),
  sessionId: z.string(),
  runId: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
  createdAt: z.string(),
  forkAnchor: z
    .looseObject({
      sdkSessionId: z.string(),
      messageId: z.string(),
      configKey: z.string().optional(),
    })
    .optional(),
});

const bashExecutionWireSchema: z.ZodType<BashExecution> = z.looseObject({
  phase: z.enum(['foreground', 'background', 'stopping', 'stopped', 'unknown']),
  controllable: z.boolean(),
  lastObservedAt: z.string(),
  foregroundTimeoutMs: z.number().optional(),
});

export const toolCallSchema: z.ZodType<ToolCall> = z.looseObject({
  transcriptOrder: z.number().optional(),
  transcriptHookOrder: z.number().optional(),
  id: z.string(),
  runId: z.string(),
  sessionId: z.string(),
  subagentId: z.string().optional(),
  name: z.string(),
  inputSummary: z.string(),
  command: z.string().optional(),
  status: z.enum(['running', 'awaiting_permission', 'succeeded', 'failed', 'denied', 'canceled']),
  output: z.string(),
  outputLength: z.number().optional(),
  outputTruncated: z.boolean().optional(),
  bashExecution: bashExecutionWireSchema.optional(),
  bashLog: z
    .looseObject({
      status: z.enum(['complete', 'partial', 'unavailable', 'receipt-only']),
      bytes: z.number().optional(),
      sourceBytes: z.number().optional(),
    })
    .optional(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  permissionId: z.string().optional(),
});

export const permissionSchema: z.ZodType<Permission> = z.looseObject({
  id: z.string(),
  runId: z.string(),
  sessionId: z.string(),
  subagentId: z.string().optional(),
  toolCallId: z.string(),
  kind: z.enum(['write', 'edit', 'delete', 'command', 'mcp', 'browser']),
  path: z.string().nullable(),
  command: z.string().nullable(),
  before: z.string().nullable(),
  after: z.string().nullable(),
  diff: z.string(),
  baseFingerprint: z.string().nullable(),
  version: z.string(),
  status: z.enum(['pending', 'allowed', 'denied', 'expired', 'canceled']),
  createdAt: z.string(),
  expiresAt: z.string(),
  reason: z.string(),
  resolutionReason: z.string().optional(),
  decisionSource: z.enum(['automatic', 'telegram']).optional(),
});

const subagentWireSchema: z.ZodType<Subagent> = z.looseObject({
  id: z.string(),
  runId: z.string(),
  sessionId: z.string(),
  kind: z.enum(['explore', 'worker']),
  title: z.string(),
  status: z.enum(['running', 'completed', 'failed', 'stopped', 'interrupted']),
  summary: z.string().nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
});

const artifactWireSchema: z.ZodType<Artifact> = z.looseObject({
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

const runEventWireSchema: z.ZodType<RunEvent> = z.looseObject({
  id: z.number(),
  runId: z.string(),
  sessionId: z.string(),
  seq: z.number(),
  type: z.string(),
  at: z.string(),
  payload: z.record(z.string(), z.unknown()),
});

export const snapshotSchema: z.ZodType<Snapshot> = z.looseObject({
  canFork: z.literal(false).optional(),
  workspace: gitSessionWorkspaceWireSchema.optional(),
  agent: agentSessionInfoSchema.optional(),
  session: sessionSchema,
  messageQueue: sessionMessageQueueSchema.optional(),
  project: projectSchema.nullable(),
  messages: z.array(messageSchema),
  inheritedMessages: z.array(inheritedMessageSchema).optional(),
  runs: z.array(runSchema),
  tools: z.array(toolCallSchema),
  subagents: z.array(subagentWireSchema).optional(),
  permissions: z.array(permissionSchema),
  artifacts: z.array(artifactWireSchema),
  attachments: z.array(attachmentSchema),
  events: z.array(runEventWireSchema),
  cursor: z.number(),
});

export const bootstrapSchema: z.ZodType<Bootstrap> = z.looseObject({
  ...configInfoFields,
  csrfToken: z.string(),
  workspaceLocation: z.string().optional(),
  workspaceLastSession: z.string().optional(),
  cursor: z.number(),
  projects: z.array(projectSchema),
  sessions: z.array(sessionSchema),
  runs: z.array(runSchema),
  artifacts: z.array(artifactWireSchema),
  pluginPreferences: pluginPreferencesSchema.optional(),
  installedPlugins: z.array(installedExternalPluginSchema).optional(),
  terminalCapabilities: terminalCapabilitiesSchema.optional(),
});
