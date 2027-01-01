/**
 * @file 定义 Codex 命令、技能目录与公开结果。
 * @implementation 限定动作，不传递原生线程、凭证或技能路径。
 * @updated 2027-01-01T16:47:00+08:00
 */
import { z } from 'zod';
import { identifier } from './binding.js';
export const codexQuerySchema = z.strictObject({ sessionId: identifier });
export const codexActionSchema = codexQuerySchema.extend({ action: z.enum(['usage', 'fork']) });
export const codexCatalogSchema = z.object({
  skills: z.array(z.object({ name: identifier, description: z.string() })),
});
export const codexActionResultSchema = z.object({
  sessionId: identifier.optional(),
  usage: z.string().optional(),
});
