/**
 * @file 定义工作台快捷操作偏好的共享契约、默认值与本地迁移决策。
 * @implementation 使用 Zod 校验 pinnedIds（自动去重）与 confirmOverrides，供后端 SQLite 仓储与前端同步 Hook 共享。
 * @updated 2026-12-27T21:23:00-08:00
 */
import { z } from 'zod';

const quickActionIdSchema = z.string().min(1).max(200);

export const quickActionPreferencesSchema = z
  .object({
    version: z.literal(1).default(1),
    pinnedIds: z.array(quickActionIdSchema).max(100).default([]),
    confirmOverrides: z
      .record(quickActionIdSchema, z.boolean())
      .refine((entries) => Object.keys(entries).length <= 200, {
        message: 'Too many quick action confirm overrides',
      })
      .default({}),
  })
  .transform((data) => ({
    version: 1 as const,
    pinnedIds: [...new Set(data.pinnedIds)],
    confirmOverrides: { ...data.confirmOverrides },
  }));

export type QuickActionPreferences = z.infer<typeof quickActionPreferencesSchema>;

export const defaultQuickActionPreferences: QuickActionPreferences = {
  version: 1,
  pinnedIds: [],
  confirmOverrides: {},
};

export function createDefaultQuickActionPreferences(): QuickActionPreferences {
  return {
    version: 1,
    pinnedIds: [],
    confirmOverrides: {},
  };
}

export function isQuickActionPreferencesEmpty(preferences: QuickActionPreferences): boolean {
  return (
    preferences.pinnedIds.length === 0 && Object.keys(preferences.confirmOverrides).length === 0
  );
}

/**
 * Reconciles server-persisted preferences with any pre-existing localStorage cache on first hydration.
 * If the server has not stored any quick actions yet while localStorage already has entries,
 * keeps local entries and signals a one-time migration write to the server; otherwise server wins.
 */
export function reconcileQuickActionPreferences(
  serverPreferences: QuickActionPreferences,
  localPreferences: QuickActionPreferences,
): { effective: QuickActionPreferences; shouldMigrateToServer: boolean } {
  if (
    isQuickActionPreferencesEmpty(serverPreferences) &&
    !isQuickActionPreferencesEmpty(localPreferences)
  ) {
    return {
      effective: quickActionPreferencesSchema.parse(localPreferences),
      shouldMigrateToServer: true,
    };
  }
  return {
    effective: quickActionPreferencesSchema.parse(serverPreferences),
    shouldMigrateToServer: false,
  };
}
