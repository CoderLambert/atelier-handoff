/**
 * @file 定义项目原生角色的手动读取、更新与撤回契约。
 * @implementation 读取使用目录版本，写请求使用读取返回的编辑版本并要求明确确认。
 * @updated 2027-01-02T13:00:00+08:00
 */
import { z } from 'zod';

export const subagentMarkdownLimit = 64 * 1024;
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const target = { id: fingerprint, version: fingerprint };
export const subagentManageRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...target, action: z.literal('read') }),
  z.strictObject({
    ...target,
    action: z.literal('update'),
    markdown: z.string().min(1).max(subagentMarkdownLimit),
    confirmed: z.literal(true),
  }),
  z.strictObject({ ...target, action: z.literal('withdraw'), confirmed: z.literal(true) }),
]);
export type SubagentManageRequest = z.infer<typeof subagentManageRequestSchema>;
export const subagentManageResponseSchema = z.looseObject({
  markdown: z.string(),
  version: fingerprint.optional(),
  withdrawal: z.enum(['restore', 'remove', 'none']).optional(),
});
