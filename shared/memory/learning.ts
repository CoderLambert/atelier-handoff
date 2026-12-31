/**
 * @file 定义项目学习状态、授权和候选反馈协议。
 * @implementation 只存固定行为、信号、会话与请求摘要及时间窗，不接受模型生成的自由指令。
 * @updated 2027-01-01T01:44:00+08:00
 */
import { z } from 'zod';
import { personalChoiceSchema as choice, personalChoicesSchema } from './personal.js';

const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const epoch = z.int().nonnegative();
const signal = z.enum(['request', 'correction', 'approval', 'routine']);
export const learningConclusionSchema = z.strictObject({
  choice,
  signal,
  explicit: z.boolean(),
  confidence: z.number().min(0).max(1),
});
export type LearningConclusion = z.infer<typeof learningConclusionSchema>;
const evidence = learningConclusionSchema
  .omit({ confidence: true })
  .extend({ session: hash, at: epoch });
export const learningStateSchema = z.strictObject({
  revision: epoch,
  route: hash.nullable(),
  since: epoch,
  choices: personalChoicesSchema,
  version: epoch,
  evidence: z.array(evidence).max(36),
  ignored: z.array(z.strictObject({ choice, until: epoch })).max(9),
  day: epoch,
  requests: z.array(hash).max(4),
  recent: z.array(z.strictObject({ key: hash, at: epoch })).max(32),
});
export type LearningState = z.infer<typeof learningStateSchema>;
export function emptyLearningState(): LearningState {
  return {
    revision: 0,
    route: null,
    since: 0,
    choices: [],
    version: 0,
    evidence: [],
    ignored: [],
    day: 0,
    requests: [],
    recent: [],
  };
}
export const learningViewSchema = z.strictObject({
  version: epoch.optional(),
  revision: epoch,
  enabled: z.boolean(),
  model: z.string().min(1).max(256).nullable(),
  route: hash.nullable(),
  reauthorize: z.boolean(),
  remaining: z.int().min(0).max(4),
  choices: personalChoicesSchema,
  candidates: z
    .array(
      z.strictObject({
        choice,
        sessions: z.int().positive().max(36),
        explicit: z.boolean(),
        expiresAt: epoch,
        conflict: choice.optional(),
        signal,
      }),
    )
    .max(9),
});
export type LearningView = z.infer<typeof learningViewSchema>;
const action = z.strictObject({ revision: epoch, confirmed: z.literal(true) });
export const learningActionSchema = z.discriminatedUnion('action', [
  action.extend({ action: z.literal('enable'), route: hash }),
  action.extend({ action: z.literal('disable') }),
  action.extend({ action: z.literal('accept'), choice, conflict: choice.optional() }),
  action.extend({ action: z.enum(['dismiss', 'forget']), choice }),
  action.extend({ action: z.literal('correct'), choice, replacement: choice }),
]);
export type LearningAction = z.infer<typeof learningActionSchema>;
