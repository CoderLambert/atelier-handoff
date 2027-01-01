/**
 * @file 项目经验向应用级手动 Skill 提炼的审批、预览与版本契约。
 * @implementation 使用统计、固定保护与生成项归属由独立账本核对，跨项目发布与撤销必须明示授权，申请方不能指定写入目标。
 * @updated 2027-01-01T02:16:00+08:00
 */
import { z } from 'zod';

const id = z.string().min(1).max(160);
const version = z.int().nonnegative();
const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const body = z.string().trim().min(1).max(2000);
const name = z.string().min(1).max(160);
const source = z.enum(['generated', 'manual', 'workspace', 'builtin', 'external', 'host']);
const description = z.string().max(500);
const revision = z.strictObject({ version, body, description });
export const skillLedgerSchema = z.strictObject({
  revision: version,
  ignored: z.array(hash).max(64),
  records: z
    .array(
      z.strictObject({
        id,
        name,
        version,
        archived: z.boolean(),
        pinned: z.boolean().optional(),
        usage: z
          .strictObject({
            count: version,
            lastUsedAt: version,
            lastEvent: version,
            recent: z.array(hash).max(64),
          })
          .optional(),
        fingerprint: hash,
        proof: hash,
        history: z.array(revision).max(6),
        createdAt: version,
        updatedAt: version,
      }),
    )
    .max(16),
});
export type SkillLedger = z.infer<typeof skillLedgerSchema>;
export function emptySkillLedger(): SkillLedger {
  return { revision: 0, ignored: [], records: [] };
}
const workflowSkill = z.strictObject({
  id,
  name,
  description,
  source,
  version,
  body: body.optional(),
  editable: z.boolean(),
  available: z.boolean(),
});
export type WorkflowSkill = z.infer<typeof workflowSkill>;
const proposal = z.strictObject({
  key: hash,
  name,
  kind: z.enum(['create', 'update', 'protected']),
  source,
  description,
  before: z.string().max(2000),
  draft: body,
  runs: z.array(id).min(2).max(8),
  version,
});
export type SkillProposal = z.infer<typeof proposal>;
export const skillEvolutionViewSchema = z.strictObject({
  revision: version,
  snapshot: hash,
  proposals: z.array(proposal).max(8),
  history: z
    .array(
      z.strictObject({
        id,
        name,
        version,
        editable: z.boolean(),
        archived: z.boolean(),
        versions: z.array(version).max(7),
        before: z.string().max(2000),
        after: z.string().max(2000),
      }),
    )
    .max(16),
});
export type SkillEvolutionView = z.infer<typeof skillEvolutionViewSchema>;
const decision = z.strictObject({ revision: version, snapshot: hash, confirmed: z.literal(true) });
export const skillEvolutionActionSchema = z.discriminatedUnion('action', [
  decision.extend({ action: z.literal('approve'), key: hash, global: z.literal(true), body }),
  decision.extend({ action: z.literal('reject'), key: hash }),
  decision.extend({ action: z.literal('undo'), id, global: z.literal(true) }),
]);
export type SkillEvolutionAction = z.infer<typeof skillEvolutionActionSchema>;
