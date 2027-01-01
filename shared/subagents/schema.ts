/**
 * @file 定义只读子代理目录、版本引用与权限预览的共享契约。
 * @implementation 严格区分原生身份与引用短名，目录只传公开元数据和固定诊断码。
 * @updated 2026-12-31T21:29:00+08:00
 */
import { z } from 'zod';
import { modeSchema } from '../agents.js';

const source = z.enum(['builtin', 'project_file', 'user_file', 'project_profile']);
export const subagentSlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const subagentIdentitySchema = z.strictObject({
  id: z.string().min(1),
  version: z.string().min(1),
  source,
});
const item = subagentIdentitySchema.extend({
  sdkName: subagentSlugSchema,
  name: z.string().min(1).max(256),
  slug: subagentSlugSchema,
  description: z.string().max(300),
  location: z.string(),
  model: z.string().optional(),
  invocation: z.enum(['auto', 'manual']),
  hasUnmappedFields: z.boolean(),
  tools: z.array(z.string()),
  missingTools: z.array(z.string()),
});
const issue = z.strictObject({
  source,
  location: z.string(),
  code: z.enum([
    'SYMLINK_REJECTED',
    'FILE_TOO_LARGE',
    'SCAN_LIMIT',
    'UNREADABLE',
    'INVALID_FRONTMATTER',
    'RESERVED_NAME',
    'SHADOWED',
    'AMBIGUOUS_NAME',
    'PROFILE_UNAVAILABLE',
    'NO_TOOLS',
    'MISSING_TOOLS',
    'UNMAPPED_FIELDS',
  ]),
});
export const subagentCatalogResponseSchema = z.strictObject({
  projectId: z.string().min(1),
  mode: modeSchema,
  previewOnly: z.literal(true),
  complete: z.boolean(),
  items: z.array(item),
  issues: z.array(issue),
});
export type SubagentCatalogItem = z.infer<typeof item>;
export type SubagentIssue = z.infer<typeof issue>;
