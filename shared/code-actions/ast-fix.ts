/**
 * @file 定义无状态行内 AI 代码修复（POST /api/projects/:id/ast-fix）的跨端共享 Zod 契约与错误码。
 * @implementation 严格锁死 256 KB 内容上限与 1 轮原位微调上限（refineRound: 0 | 1），统一复用 #shared/lsp/types.js 的 UTF-16 1-based 诊断与编辑坐标。
 * @updated 2026-12-27T10:12:00-08:00
 */
import { z } from 'zod';
import { lspDiagnosticSchema, lspTextEditSchema } from '#shared/lsp/types.js';

export const AST_FIX_MAX_CONTENT_BYTES = 262_144;
export const AST_FIX_MAX_TURNS = 3;
export const AST_FIX_TOTAL_TIMEOUT_MS = 25_000;

export const AST_FIX_ERROR_CODES = {
  INVALID_PATH: 'AST_FIX_INVALID_PATH',
  REFINE_LIMIT_REACHED: 'AST_FIX_REFINE_LIMIT_REACHED',
  FILE_TOO_LARGE: 'AST_FIX_FILE_TOO_LARGE',
  VERSION_CONFLICT: 'AST_FIX_VERSION_CONFLICT',
  DRY_RUN_FAILED: 'AST_FIX_DRY_RUN_FAILED',
  MAX_TURNS_EXCEEDED: 'AST_FIX_MAX_TURNS_EXCEEDED',
  BINARY_UNAVAILABLE: 'AST_RULES_BINARY_UNAVAILABLE',
  TIMEOUT: 'AST_FIX_TIMEOUT',
} as const;

export const astFixRequestSchema = z
  .strictObject({
    filePath: z.string().min(1).max(500),
    documentVersion: z.number().int().min(1),
    content: z.string().max(AST_FIX_MAX_CONTENT_BYTES),
    diagnostic: lspDiagnosticSchema,
    refineInstruction: z.string().trim().min(1).max(400).optional(),
    previousProposal: z.string().max(32_768).optional(),
    refineRound: z.union([z.literal(0), z.literal(1)]).default(0),
  })
  .refine((val) => (val.refineInstruction ? val.refineRound === 1 : val.refineRound === 0), {
    message: 'Inline refinement is limited to at most 1 round.',
  });
export type AstFixRequest = z.infer<typeof astFixRequestSchema>;

export const astFixStepSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  durationMs: z.number().int().min(0),
  status: z.enum(['ok', 'retry', 'failed']),
});
export type AstFixStep = z.infer<typeof astFixStepSchema>;

export const astFixSseEventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('status'),
    stage: z.enum(['context', 'generate', 'dry-run', 'retry']),
    message: z.string(),
  }),
  z.strictObject({ type: z.literal('step'), step: astFixStepSchema }),
  z.strictObject({
    type: z.literal('proposal'),
    documentVersion: z.number().int().min(1),
    refineRound: z.union([z.literal(0), z.literal(1)]),
    edits: z.array(lspTextEditSchema).min(1),
    previewBefore: z.string(),
    previewAfter: z.string(),
    dryRun: z.strictObject({ astRemaining: z.literal(0), newTsErrors: z.literal(0) }),
    steps: z.array(astFixStepSchema),
  }),
  z.strictObject({
    type: z.literal('degraded'),
    reason: z.enum(['DRY_RUN_FAILED', 'MAX_TURNS_EXCEEDED']),
    message: z.string(),
    candidateEdits: z.array(lspTextEditSchema).optional(),
    remainingErrors: z.array(z.string()).max(10),
  }),
  z.strictObject({ type: z.literal('error'), code: z.string(), message: z.string() }),
  z.strictObject({ type: z.literal('done') }),
]);
export type AstFixSseEvent = z.infer<typeof astFixSseEventSchema>;
