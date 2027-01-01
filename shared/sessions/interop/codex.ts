/**
 * @file 定义 Codex 命令、技能目录与公开结果。
 * @implementation 限定动作，不传递原生线程、凭证或技能路径。
 * @updated 2027-01-01T20:10:00+08:00
 */
import { z } from 'zod';
import { identifier } from './binding.js';
export const codexQuerySchema = z.strictObject({ sessionId: identifier });
export const codexOriginSchema = z.strictObject({ sessionId: identifier, side: z.boolean() });
export type CodexOrigin = z.infer<typeof codexOriginSchema>;
export const codexActionSchema = z
  .discriminatedUnion('action', [
    codexQuerySchema.extend({ action: z.literal('usage') }),
    codexQuerySchema.extend({
      action: z.literal('fork'),
      side: z.boolean().optional(),
      question: z.string().trim().min(1).max(32000).optional(),
    }),
  ])
  .refine((input) => input.action !== 'fork' || !input.question || input.side);
export type CodexForkInput = Extract<z.infer<typeof codexActionSchema>, { action: 'fork' }>;
export const codexCatalogSchema = z.object({
  skills: z.array(z.object({ name: identifier, description: z.string() })),
});
export const codexActionResultSchema = z.object({
  sessionId: identifier.optional(),
  usage: z.string().optional(),
  lifetimeTokens: z.int().nonnegative().optional(),
  activeDays: z.int().nonnegative().optional(),
});

export const codexAccessSchema = z.enum(['read-only', 'auto', 'full-access']);
export const codexEffortSchema = z.enum([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
  'persistent',
]);
export const codexPreferencesSchema = z.object({
  codexMode: z.enum(['plan', 'default']).optional(),
  codexAccess: codexAccessSchema.optional(),
  codexEffort: codexEffortSchema.optional(),
});
export type CodexAccess = z.infer<typeof codexAccessSchema>;
export type CodexEffort = z.infer<typeof codexEffortSchema>;
export type CodexPreferences = z.infer<typeof codexPreferencesSchema>;
