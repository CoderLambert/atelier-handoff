/**
 * @file 项目任务复盘的可核验工具证据和用户决策。
 * @implementation 只保留受控分类、标识和证据摘要，用户不能从 API 伪造已验证经验。
 * @updated 2027-01-01T01:54:00+08:00
 */
import { z } from 'zod';

const id = z.string().min(1).max(160);
const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const epoch = z.int().nonnegative();
export const recoveryEvidenceSchema = z.strictObject({
  manager: z.enum(['npm', 'pnpm', 'yarn']),
  check: z.enum(['build', 'test', 'check', 'lint', 'typecheck']),
  cause: z.enum(['dependencies', 'types', 'assertion', 'lint']),
  repair: z.enum(['install', 'edit']),
  failureId: id,
  repairId: id,
  verificationId: id,
  verifiedAt: epoch,
});
export type RecoveryEvidence = z.infer<typeof recoveryEvidenceSchema>;
const record = recoveryEvidenceSchema.extend({
  id,
  runId: id,
  sessionId: id,
  confirmed: z.boolean(),
});
const stored = record.extend({ environment: hash, proof: hash });
export const experienceStateSchema = z.strictObject({
  suppressed: z.array(hash).max(64).optional(),
  revision: epoch,
  enabled: z.boolean(),
  since: epoch,
  entries: z.array(stored).max(64),
});
export type ExperienceState = z.infer<typeof experienceStateSchema>;
export function emptyExperienceState(): ExperienceState {
  return { revision: 0, enabled: false, since: 0, entries: [] };
}
export const experienceViewSchema = z.strictObject({
  revision: epoch,
  enabled: z.boolean(),
  entries: z
    .array(record.extend({ status: z.enum(['current', 'expired', 'missing', 'changed']) }))
    .max(64),
});
export type ExperienceView = z.infer<typeof experienceViewSchema>;
const decision = z.strictObject({ revision: epoch, confirmed: z.literal(true) });
export const experienceActionSchema = z.discriminatedUnion('action', [
  decision.extend({ action: z.enum(['enable', 'disable']) }),
  decision.extend({ action: z.enum(['accept', 'dismiss', 'forget']), id }),
]);
export type ExperienceAction = z.infer<typeof experienceActionSchema>;
