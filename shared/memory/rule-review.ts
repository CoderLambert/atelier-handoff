/**
 * @file 定义规则顾问的证据、确认请求、只读结果和宿主表单接口。
 * @implementation 严格限制草稿、证据、模型输出及关系类型，采用操作只回传用户选择的草稿。
 * @updated 2027-01-01T01:31:00+08:00
 */
import { z } from 'zod';

const revision = z.string().regex(/^[a-f0-9]{64}$/u);
const evidenceId = z.string().min(1).max(64);
export const ruleReviewDraftSchema = z.strictObject({
  id: z.string().trim().min(1).max(256).optional(),
  sessionId: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().min(1).max(512),
  content: z.string().trim().min(1).max(2000),
  locale: z.enum(['zh', 'en']),
});
export type RuleReviewDraft = z.infer<typeof ruleReviewDraftSchema>;
export const ruleEvidenceSchema = z.strictObject({
  id: evidenceId,
  kind: z.enum([
    'project',
    'scoped',
    'skill',
    'globalSkill',
    'agent',
    'advisor',
    'memory',
    'personal',
  ]),
  source: z.string().trim().min(1).max(320),
  line: z.int().nonnegative(),
  paths: z.array(z.string().max(160)).max(4),
  excerpt: z.string().trim().min(1).max(360),
  scope: z.enum(['project', 'conditional', 'available', 'automatic', 'selected', 'default']),
});
export type RuleEvidence = z.infer<typeof ruleEvidenceSchema>;
export const ruleReviewPreviewSchema = z.strictObject({
  revision,
  model: z.string().min(1).max(256).nullable(),
  partial: z.boolean(),
  sensitive: z.boolean(),
  evidence: z.array(ruleEvidenceSchema).max(6),
});
export type RuleReviewPreview = z.infer<typeof ruleReviewPreviewSchema>;
export const ruleReviewRequestSchema = z.strictObject({
  draft: ruleReviewDraftSchema,
  revision,
  confirmed: z.literal(true),
});
export type RuleReviewRequest = z.infer<typeof ruleReviewRequestSchema>;
export const ruleFindingSchema = z.strictObject({
  evidenceId,
  relation: z.enum([
    'independent',
    'duplicate',
    'complementary',
    'overlap',
    'conflict',
    'insufficient',
  ]),
  explanation: z.string().trim().min(1).max(500),
});
export const ruleReviewResultSchema = z.strictObject({
  revision,
  suggestion: z.string().trim().min(1).max(2000),
  findings: z.array(ruleFindingSchema).min(1).max(6),
});
export type RuleReviewResult = z.infer<typeof ruleReviewResultSchema>;

export interface RuleReviewProps {
  projectId: string;
  id?: string;
  title: string;
  content: string;
  disabled: boolean;
  onApply: (content: string, asNote: boolean) => void;
  bindGuard: (check: (() => Promise<boolean>) | null) => void;
}
