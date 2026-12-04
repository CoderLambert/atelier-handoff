/**
 * @file 定义会话命令及其运行时请求边界。
 * @implementation 定义 `/plan` 与 `/compact` 命令解析、版本化模式、压缩输入、实时修订与评审决定的校验契约，并兼容旧版提案。
 * @updated 2026-12-05T00:26:00+08:00
 */
import { z } from 'zod';

export const sessionCommandNames = ['plan', 'compact'] as const;
export const sessionCommandName = z.enum(sessionCommandNames);
export type SessionCommandName = z.infer<typeof sessionCommandName>;

export const compactFocusLimit = 2_000;
export const compactSessionInputSchema = z.strictObject({
  focus: z.string().trim().max(compactFocusLimit).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});
export type CompactSessionInput = z.infer<typeof compactSessionInputSchema>;

export function parseSessionCommand(
  text: string,
): { name: SessionCommandName; argument: string } | null {
  const match = /^\/([a-z][a-z0-9-]*)(?=\s|$)/u.exec(text.trimStart());
  const name = sessionCommandName.safeParse(match?.[1]);
  return match && name.success
    ? { name: name.data, argument: text.trimStart().slice(match[0].length).trim() }
    : null;
}

export const planProposalSchema = z.strictObject({
  text: z.string().trim().min(1).max(24_000),
  revision: z.string().uuid(),
  state: z.enum(['review', 'cancelled', 'approved']),
});
export type PlanProposal = z.infer<typeof planProposalSchema>;

export const planModeSchema = z.enum(['on', 'off']);
export type PlanMode = z.infer<typeof planModeSchema>;
export const sessionPlanModeSchema = z.strictObject({
  mode: planModeSchema,
  pending: planModeSchema.optional(),
  version: z.uuid(),
});
export type SessionPlanMode = z.infer<typeof sessionPlanModeSchema>;
export const planModeInputSchema = z.strictObject({
  mode: planModeSchema,
  expectedVersion: z.uuid().nullable(),
});
export type PlanModeInput = z.infer<typeof planModeInputSchema>;

export const planFeedbackLimit = 4_000;
export const planTextLimit = 24_000;
export const livePlanRevisionSummarySchema = z.strictObject({
  revision: z.uuid(),
  title: z.string().trim().min(1).max(planTextLimit),
  state: z.enum([
    'review',
    'approving',
    'approved',
    'revised',
    'dismissed',
    'expired',
    'interrupted',
  ]),
  createdAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().optional(),
});
export type LivePlanRevisionSummary = z.infer<typeof livePlanRevisionSummarySchema>;
export const livePlanSchema = z.strictObject({
  phase: z.enum(['planning', 'editing', 'ended']),
  revisions: z.array(livePlanRevisionSummarySchema),
});
export type LivePlan = z.infer<typeof livePlanSchema>;
export const planRevisionDetailSchema = livePlanRevisionSummarySchema.extend({
  text: z.string().min(1).max(planTextLimit),
  feedback: z.string().max(planFeedbackLimit).optional(),
});
export type PlanRevisionDetail = z.infer<typeof planRevisionDetailSchema>;

export const livePlanDecisionSchema = z.strictObject({
  action: z.enum(['approve', 'revise', 'dismiss']),
  revision: z.uuid(),
  feedback: z.string().trim().max(planFeedbackLimit).optional(),
});
export type LivePlanDecision = z.infer<typeof livePlanDecisionSchema>;
export const planDecisionSchema = z.union([
  z.strictObject({ action: z.literal('cancel'), revision: z.uuid() }),
  livePlanDecisionSchema,
]);
export type PlanDecision = z.infer<typeof planDecisionSchema>;
