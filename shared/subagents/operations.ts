/**
 * @file 定义只读 Diff 审查与片段预览的业务契约。
 * @implementation 按操作严格区分输入与输出，限制文本、证据和文件路径；对象版本按原值传递，不裁切代码。
 * @updated 2026-12-31T22:18:00+08:00
 */
import { z } from 'zod';
import { gitPath } from '../git/git-workbench.js';

const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((s) => !s.includes('\0') && !/[\uD800-\uDFFF]/u.test(s));
const required = (max: number) => text(max).regex(/\S/u);
const objectVersion = required(256).refine((s) => s === s.trim() && !/\p{Cc}/u.test(s));
const review = { operationId: z.literal('review-diff'), objectVersion };
const snippet = { operationId: z.literal('generate-snippet'), objectVersion };

export const subagentOperationInputSchema = z.discriminatedUnion('operationId', [
  z.strictObject({ ...review, input: z.strictObject({ diff: required(48_000) }) }),
  z.strictObject({
    ...snippet,
    input: z.strictObject({
      language: required(64).refine((s) => !/\p{Cc}/u.test(s)),
      requirement: required(4_000),
      current: text(24_000).optional(),
    }),
  }),
]);

const finding = z.strictObject({
  path: gitPath.refine((s) => !/^[a-z]:|[\\\p{Cc}\p{Cf}]/iu.test(s)),
  line: z.int().positive(),
  message: required(1_000),
  evidence: required(512).refine((s) => !/[\r\n]/u.test(s)),
});
export const subagentOperationResultSchema = z.discriminatedUnion('operationId', [
  z.strictObject({
    ...review,
    output: z.strictObject({ summary: required(2_000), findings: z.array(finding).max(20) }),
  }),
  z.strictObject({ ...snippet, output: z.strictObject({ code: required(16_000) }) }),
]);

export type SubagentOperationInput = z.infer<typeof subagentOperationInputSchema>;
export type SubagentOperationResult = z.infer<typeof subagentOperationResultSchema>;
