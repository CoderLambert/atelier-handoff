/**
 * @file 读写持久化的工作台快捷操作偏好（置顶项与二次确认覆盖）。
 * @implementation 复用 SQLite settings 键值表原子保存完整偏好快照，缺失或损坏时安全回退默认值。
 * @updated 2026-12-27T21:23:00-08:00
 */
import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  createDefaultQuickActionPreferences,
  quickActionPreferencesSchema,
  type QuickActionPreferences,
} from '#shared/actions/index.js';
import { settings } from '../schema/settings.js';

const preferencesKey = 'quick-action-preferences-v1';

export function quickActionPreferencesRepository(db: BetterSQLite3Database) {
  return {
    read(): QuickActionPreferences {
      const row = db
        .select({ value: settings.value })
        .from(settings)
        .where(eq(settings.key, preferencesKey))
        .get();
      if (row) {
        try {
          const parsed = quickActionPreferencesSchema.safeParse(JSON.parse(row.value));
          if (parsed.success) return parsed.data;
        } catch {
          // Invalid stored JSON falls back to defaults.
        }
      }
      return createDefaultQuickActionPreferences();
    },
    save(preferences: QuickActionPreferences): QuickActionPreferences {
      const validated = quickActionPreferencesSchema.parse(preferences);
      const value = JSON.stringify(validated);
      db.insert(settings)
        .values({ key: preferencesKey, value })
        .onConflictDoUpdate({ target: settings.key, set: { value } })
        .run();
      return validated;
    },
  };
}
