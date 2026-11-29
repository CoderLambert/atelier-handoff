/**
 * @file 定义会话命令及其运行时请求边界。
 * @implementation 保持命令识别、参数校验和执行策略分离。
 * @updated 2026-11-29T17:18:00+08:00
 */
import { z } from 'zod';

export const sessionCommandNames = ['plan', 'btw'] as const;
export const sessionCommandName = z.enum(sessionCommandNames);
export type SessionCommandName = z.infer<typeof sessionCommandName>;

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

export const planDecisionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('cancel'), revision: z.string().uuid() }),
  z.strictObject({ action: z.literal('approve'), revision: z.string().uuid() }),
]);
export type PlanDecision = z.infer<typeof planDecisionSchema>;

export const sideQuestionSchema = z.strictObject({
  question: z.string().trim().min(1).max(4_000),
});
export const sideAnswerSchema = z.strictObject({ answer: z.string(), contextLimited: z.boolean() });
export type SideAnswer = z.infer<typeof sideAnswerSchema>;
