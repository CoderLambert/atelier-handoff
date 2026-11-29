/**
 * @file 侧边对话的持久数据和公开操作契约。
 * @implementation 区分可呈现在右栏的元数据和仅运行时可读的模型上下文。
 * @updated 2026-11-29T23:50:00+08:00
 */
import { z } from 'zod';

export const sideChatModeSchema = z.enum(['discussion', 'project']);
export type SideChatMode = z.infer<typeof sideChatModeSchema>;

export const createSideChatSchema = z
  .strictObject({
    idempotencyKey: z.uuid(),
    anchorMessageId: z.uuid().optional(),
    empty: z.literal(true).optional(),
    reuseExisting: z.literal(true).optional(),
  })
  .refine(
    ({ anchorMessageId, empty, reuseExisting }) =>
      [anchorMessageId, empty, reuseExisting].filter(Boolean).length <= 1,
  );

export type CreateSideChat = z.infer<typeof createSideChatSchema>;

export const updateSideChatSchema = z.strictObject({ mode: sideChatModeSchema });

export const sessionDeleteSchema = z.strictObject({ sideChatIds: z.array(z.uuid()).optional() });

export const sideChatSeedSchema = z.strictObject({
  version: z.literal(1),
  history: z
    .array(z.strictObject({ role: z.enum(['user', 'assistant']), text: z.string().max(4_096) }))
    .max(40),
  toolReceipts: z
    .array(z.strictObject({ tool: z.string().max(100), status: z.literal('succeeded') }))
    .max(8),
});
export type SideChatSeed = z.infer<typeof sideChatSeedSchema>;

export interface SideChatInfo {
  sessionId: string;
  parentSessionId: string;
  projectId: string;
  title: string;
  mode: SideChatMode;
  createdAt: string;
  anchorMessageId: string | null;
  contextState: 'none' | 'ready' | 'limited';
}

export interface SideChatRecord extends Omit<SideChatInfo, 'title'> {
  promoted: boolean;
  empty: boolean;
  requestedAnchorMessageId: string | null;
  seed: SideChatSeed;
  routeKey: string | null;
}
