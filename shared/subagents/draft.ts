/**
 * @file 统一主对话起草与手动 Markdown 新建预览的输入输出。
 * @implementation 限定原生生成字段及单层文件名；预览只返回调用方草稿，不包含落盘授权。
 * @updated 2026-12-31T21:49:00+08:00
 */
import { z } from 'zod';
import { subagentSlugSchema } from './schema.js';

export const draftFieldsSchema = z.strictObject({
  name: subagentSlugSchema,
  description: z.string().trim().min(1).max(1000),
  instructions: z.string().trim().min(1).max(32000),
  tools: z
    .array(z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,127}$/))
    .min(1)
    .max(64)
    .optional(),
  model: z
    .string()
    .regex(/^(?!(?:fast|subagent)$)[a-z0-9][a-z0-9_.:-]{0,127}$/i)
    .optional(),
  maxTurns: z.int().positive().max(100).optional(),
});
export const draftScopeSchema = z.enum(['project', 'user']);
export const draftRequestSchema = z.strictObject({
  scope: draftScopeSchema,
  file: z
    .string()
    .regex(/^(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\.)[a-z0-9][a-z0-9_-]{0,99}\.md$/i)
    .endsWith('.md'),
  draft: z.discriminatedUnion('kind', [
    draftFieldsSchema.extend({ kind: z.literal('fields') }),
    z.strictObject({ kind: z.literal('markdown'), markdown: z.string().min(1).max(65536) }),
  ]),
});
export const draftPreviewSchema = z.strictObject({
  previewOnly: z.literal(true),
  conflictsChecked: z.boolean(),
  target: z.string(),
  name: z.string(),
  markdown: z.string(),
  digest: z.string(),
  tools: z.array(z.string()),
  warnings: z.array(
    z.enum([
      'UNMAPPED_FIELDS',
      'TOOLS_RESTRICTED',
      'TOOLS_INHERITED',
      'NO_TOOLS',
      'EMPTY_INSTRUCTIONS',
      'MODEL_UNVERIFIED',
    ]),
  ),
});
