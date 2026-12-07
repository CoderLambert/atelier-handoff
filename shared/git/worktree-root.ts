/**
 * @file 定义受管工作树存储目录配置契约与校验 schema。
 * @implementation 供后端设置路由与前端设置表单共享自定义工作树目录的读写结构。
 * @updated 2026-12-07T08:40:00-06:00
 */
import { z } from 'zod';

export const worktreeRootSettingsSchema = z.strictObject({
  customRoot: z.string().min(1).nullable(),
  effectiveRoot: z.string().min(1),
  defaultRoot: z.string().min(1),
  activeLinkedCount: z.number().int().min(0),
  pendingOperationsCount: z.number().int().min(0),
  canModify: z.boolean(),
});

export type WorktreeRootSettings = z.infer<typeof worktreeRootSettingsSchema>;

export const updateWorktreeRootInputSchema = z.strictObject({
  customRoot: z.string().trim().min(1).max(1000).nullable(),
});

export type UpdateWorktreeRootInput = z.infer<typeof updateWorktreeRootInputSchema>;
