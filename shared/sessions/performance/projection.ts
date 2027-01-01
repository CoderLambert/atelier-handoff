/**
 * @file 定义会话时间线投影及大文本引用。
 * @implementation 各条目独立分页，思考与正文分别寻址，工具摘要省略输入、回执及审批正文。
 * @updated 2027-01-01T03:07:24+08:00
 */
import { z } from 'zod';
import { bashExecutionSchema } from '#shared/run/bash-execution.js';
import { subagentSchema } from '#shared/run/subagents.js';
import { artifactSchema, runStatuses } from '#shared/run/types.js';
import { livePlanRevisionSummarySchema, livePlanSchema } from '../session-commands.js';
import { transcriptJsonBytes, transcriptLimits } from './bounds.js';
import {
  transcriptCursorSchema,
  transcriptIdSchema,
  transcriptRevisionSchema,
} from './identity.js';

const transcriptContentReferenceSchema = z
  .looseObject({
    format: z.literal('reference'),
    contentId: transcriptCursorSchema,
    revision: transcriptRevisionSchema,
    preview: z.string(),
    utf16Length: transcriptRevisionSchema,
  })
  .refine((content) => content.preview.length <= content.utf16Length);

export const transcriptTextSchema = z.discriminatedUnion('format', [
  z.looseObject({ format: z.literal('inline'), text: z.string() }),
  transcriptContentReferenceSchema,
]);

const entryFields = {
  id: transcriptIdSchema,
  position: z.int().positive(),
  revision: transcriptRevisionSchema,
  runId: transcriptIdSchema,
  transcriptOrder: z.number().optional(),
};

const toolSummaryFields = {
  toolCallId: transcriptIdSchema,
  name: z.string(),
  label: z.string().optional(),
  status: z.enum(['running', 'awaiting_permission', 'succeeded', 'failed', 'denied', 'canceled']),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  subagentId: transcriptIdSchema.optional(),
  permissionId: transcriptIdSchema.optional(),
  hasDetails: z.boolean(),
};

const toolSummarySchema = z.looseObject({
  ...entryFields,
  ...toolSummaryFields,
  kind: z.literal('tool'),
  presentation: z
    .enum(['standard', 'bash', 'render-ui', 'read-image', 'scheduled-task'])
    .optional(),
  bashPhase: bashExecutionSchema.shape.phase.optional(),
  bashControllable: bashExecutionSchema.shape.controllable.optional(),
  savedLog: z.enum(['complete', 'partial', 'unavailable', 'receipt-only']).optional(),
  exitCode: z.int().nullable().optional(),
});

const toolSummaryKeys = new Set(Object.keys(toolSummarySchema.shape));

const entrySchemas = [
  z.looseObject({
    ...entryFields,
    kind: z.literal('run'),
    status: z.enum(runStatuses),
    purpose: z.enum(['plan-proposal', 'compact']).optional(),
    planPhase: livePlanSchema.shape.phase.optional(),
    createdAt: z.string(),
    startedAt: z.string().nullable(),
    endedAt: z.string().nullable(),
  }),
  z.looseObject({
    ...entryFields,
    kind: z.literal('message'),
    messageId: transcriptIdSchema,
    runId: transcriptIdSchema.nullable(),
    role: z.enum(['user', 'assistant']),
    createdAt: z.string(),
    text: transcriptTextSchema,
  }),
  z
    .looseObject({
      ...entryFields,
      kind: z.literal('text-part'),
      messageId: transcriptIdSchema,
      start: transcriptRevisionSchema,
      end: transcriptRevisionSchema,
      at: z.string(),
    })
    .refine((part) => part.end > part.start),
  z.looseObject({
    ...entryFields,
    kind: z.literal('thinking'),
    messageId: transcriptIdSchema,
    text: transcriptTextSchema,
    at: z.string(),
  }),
  toolSummarySchema.refine((summary) =>
    Object.keys(summary).every((key) => toolSummaryKeys.has(key)),
  ),
  z.looseObject({
    ...entryFields,
    kind: z.literal('notice'),
    notice: z.enum([
      'api_retry',
      'api_error',
      'tool_blocked',
      'tool_preparing',
      'tool_interrupted',
    ]),
    at: z.string(),
    toolCallId: transcriptIdSchema.optional(),
    toolName: z.string().optional(),
    code: z.string().optional(),
    attempt: transcriptRevisionSchema.optional(),
    maxRetries: transcriptRevisionSchema.optional(),
  }),
  z.looseObject({
    ...entryFields,
    kind: z.literal('permission'),
    permissionId: transcriptIdSchema,
    decisionVersion: transcriptIdSchema,
    permissionKind: z.enum(['write', 'edit', 'delete', 'command', 'mcp', 'browser']),
    toolCallId: transcriptIdSchema,
    status: z.enum(['pending', 'allowed', 'denied', 'expired', 'canceled']),
    createdAt: z.string(),
    expiresAt: z.string(),
  }),
  z.looseObject({
    ...entryFields,
    kind: z.literal('artifact'),
    artifactId: transcriptIdSchema,
    ...artifactSchema.pick({ name: true, mime: true, availability: true }).shape,
    createdAt: z.string(),
  }),
  z.looseObject({
    ...entryFields,
    kind: z.literal('task'),
    taskId: transcriptIdSchema,
    status: z.enum(['pending', 'in_progress', 'completed']),
    owner: transcriptIdSchema.optional(),
    content: transcriptTextSchema,
  }),
  z.looseObject({
    ...entryFields,
    kind: z.literal('task-dependency'),
    taskId: transcriptIdSchema,
    blockedByTaskId: transcriptIdSchema,
  }),
  z.looseObject({
    ...entryFields,
    kind: z.literal('plan-review'),
    planKind: z.enum(['live', 'proposal']),
    planRevision: transcriptIdSchema,
    title: transcriptTextSchema,
    state: livePlanRevisionSummarySchema.shape.state,
    createdAt: z.string(),
  }),
  z.looseObject({
    ...entryFields,
    kind: z.literal('attachment'),
    attachmentId: transcriptIdSchema,
    runId: transcriptIdSchema.nullable(),
    name: z.string(),
    mime: z.string(),
    size: transcriptRevisionSchema,
  }),
  z.looseObject({
    ...entryFields,
    kind: z.literal('subagent'),
    subagentId: transcriptIdSchema,
    ...subagentSchema.pick({ title: true, status: true, startedAt: true, endedAt: true }).shape,
  }),
] as const;

export const transcriptEntrySchema = z
  .discriminatedUnion('kind', entrySchemas)
  .refine((entry) => transcriptJsonBytes(entry) <= transcriptLimits.entryBytes);

export type TranscriptEntry = z.infer<typeof transcriptEntrySchema>;
export type TranscriptText = z.infer<typeof transcriptTextSchema>;
