/**
 * @file 解码规则复核的本地预览与网关结果。
 * @implementation 复用共享字段限制，允许扩展响应元数据，拒绝重复或未绑定的证据。
 * @updated 2027-01-01T01:33:00+08:00
 */
import { z } from 'zod';
import {
  ruleEvidenceSchema,
  ruleFindingSchema,
  ruleReviewPreviewSchema,
  ruleReviewResultSchema,
} from '@shared/memory/rule-review';

export const ruleReviewPreviewResponseSchema = z.looseObject({
  ...ruleReviewPreviewSchema.shape,
  evidence: z
    .array(z.looseObject(ruleEvidenceSchema.shape))
    .max(6)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length),
});
export const ruleReviewResultResponseSchema = z.looseObject({
  ...ruleReviewResultSchema.shape,
  findings: z
    .array(z.looseObject(ruleFindingSchema.shape))
    .min(1)
    .max(6)
    .refine((items) => new Set(items.map((item) => item.evidenceId)).size === items.length),
});
