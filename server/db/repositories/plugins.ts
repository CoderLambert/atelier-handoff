/**
 * @file 实现工作台插件启用偏好的 Drizzle 仓储（Phase 1–2 保持 SQLite v29 零迁移）。
 * @implementation 复用既有 settings 表 workbench-plugins-v1 键持久化全局与按项目开关偏好，预留 Phase 3 已安装外部插件列表接口（当前返回空数组）以保障 v29 纯代码无损回退。
 * @updated 2026-12-17T11:32:00+08:00
 */
import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  parsePluginPreferences,
  pluginPreferencesSchema,
  WORKBENCH_PLUGINS_SETTINGS_KEY,
  type InstalledExternalPlugin,
  type PluginPreferences,
} from '#shared/plugins/index.js';
import { settings } from '../schema/settings.js';

export function pluginsRepository(db: BetterSQLite3Database) {
  return {
    readPreferences(): PluginPreferences {
      const row = db
        .select({ value: settings.value })
        .from(settings)
        .where(eq(settings.key, WORKBENCH_PLUGINS_SETTINGS_KEY))
        .get();
      if (!row) return parsePluginPreferences(undefined);
      try {
        return parsePluginPreferences(JSON.parse(row.value));
      } catch {
        return parsePluginPreferences(undefined);
      }
    },

    savePreferences(preferences: PluginPreferences): PluginPreferences {
      const validated = pluginPreferencesSchema.parse(preferences);
      const value = JSON.stringify(validated);
      db.insert(settings)
        .values({ key: WORKBENCH_PLUGINS_SETTINGS_KEY, value })
        .onConflictDoUpdate({ target: settings.key, set: { value } })
        .run();
      return validated;
    },

    listInstalled(): InstalledExternalPlugin[] {
      return [];
    },

    getInstalled(_id: string): InstalledExternalPlugin | undefined {
      return undefined;
    },
  };
}
