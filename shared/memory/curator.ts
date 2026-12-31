/**
 * @file 定义项目知识诊断、保护及手动归档恢复协议。
 * @implementation 只读建议不含操作指令，维护命令绑定预览版本、标识和用户全局确认。
 * @updated 2027-01-01T02:16:00+08:00
 */
import { z } from 'zod';
const id = z.string().min(1).max(160);
const revision = z.int().nonnegative();
const snapshot = z.string().regex(/^[a-f0-9]{64}$/u);
const text = z.string().min(1).max(240);
const finding = z.strictObject({
  kind: z.enum(['merge', 'conflict', 'duplicate']),
  left: text,
  right: text,
  pinned: z.boolean(),
});
export type CuratorFinding = z.infer<typeof finding>;
export const curatorViewSchema = z.strictObject({
  snapshot,
  revision,
  available: z.boolean(),
  partial: z.boolean(),
  findings: z.array(finding).max(24),
  experiences: z
    .array(
      z.strictObject({
        runId: id,
        sessionId: id,
        verifiedAt: revision,
        status: z.enum(['expired', 'changed', 'missing']),
      }),
    )
    .max(64),
  skills: z
    .array(
      z.strictObject({
        id,
        name: id,
        version: revision,
        archived: z.boolean(),
        pinned: z.boolean(),
        managed: z.boolean(),
        uses: revision,
        lastUsedAt: revision.nullable(),
        idle: z.boolean(),
        body: z.string().max(2000),
      }),
    )
    .max(16),
});
export type CuratorView = z.infer<typeof curatorViewSchema>;
export const curatorActionSchema = z.strictObject({
  snapshot,
  revision,
  id,
  action: z.enum(['pin', 'unpin', 'archive', 'restore']),
  confirmed: z.literal(true),
  global: z.literal(true),
});
export type CuratorAction = z.infer<typeof curatorActionSchema>;
