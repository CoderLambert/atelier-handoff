/**
 * @file 实现工作台插件偏好、已安装外部插件元数据与通用 PluginStorage 的 Drizzle 仓储。
 * @implementation 复用 settings 表持久化偏好，并在 SQLite v31 installed_plugins 与 plugin_storage 表上提供类型化读写与前缀/作用域隔离查询。
 * @updated 2026-12-17T03:50:00-08:00
 */
import { and, asc, count, eq, gte, lt } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  externalPluginManifestSchema,
  externalPluginPermissions,
  externalPluginSourceSchema,
  installedExternalPluginSchema,
  parsePluginPreferences,
  pluginPreferencesSchema,
  WORKBENCH_PLUGINS_SETTINGS_KEY,
  type InstalledExternalPlugin,
  type PluginPreferences,
} from '#shared/plugins/index.js';
import { z } from 'zod';
import { installedPlugins, pluginStorage } from '../schema/plugins.js';
import { settings } from '../schema/settings.js';
import type {
  InstalledExternalPluginRecord,
  PluginStorageRow,
} from '#server/modules/plugins/types.js';

const grantedPermissionsSchema = z.array(z.enum(externalPluginPermissions));

function nextPrefixBound(prefix: string): string | undefined {
  for (let i = prefix.length - 1; i >= 0; i -= 1) {
    const code = prefix.charCodeAt(i);
    if (code < 0xffff) {
      return `${prefix.slice(0, i)}${String.fromCharCode(code + 1)}`;
    }
  }
  return undefined;
}

function mapInstalledRow(
  row: typeof installedPlugins.$inferSelect,
): InstalledExternalPluginRecord | undefined {
  try {
    const manifest = externalPluginManifestSchema.parse(JSON.parse(row.manifestJson));
    const source = externalPluginSourceSchema.parse(JSON.parse(row.sourceJson));
    const grantedPermissions = grantedPermissionsSchema.parse(
      JSON.parse(row.grantedPermissionsJson),
    );
    const validated = installedExternalPluginSchema.parse({
      id: row.id,
      manifest,
      source,
      grantedPermissions,
      packageDigest: row.packageDigest ?? '',
      trustLevel: row.trustLevel ?? 'sandboxed',
      trustedApprovedAt: row.trustedApprovedAt ?? null,
      trustedApprovedDigest: row.trustedApprovedDigest ?? null,
      installedAt: row.installedAt,
      updatedAt: row.updatedAt,
    });
    return {
      ...validated,
      installDir: row.installDir,
    };
  } catch {
    return undefined;
  }
}

function stripInstallDir(record: InstalledExternalPluginRecord): InstalledExternalPlugin {
  const { installDir: _installDir, ...publicRecord } = record;
  return publicRecord;
}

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
      const rows = db
        .select()
        .from(installedPlugins)
        .orderBy(asc(installedPlugins.installedAt), asc(installedPlugins.id))
        .all();
      const items: InstalledExternalPlugin[] = [];
      for (const row of rows) {
        const mapped = mapInstalledRow(row);
        if (mapped) items.push(stripInstallDir(mapped));
      }
      return items;
    },

    getInstalled(id: string): InstalledExternalPlugin | undefined {
      const record = this.getInstalledRecord(id);
      return record ? stripInstallDir(record) : undefined;
    },

    getInstalledRecord(id: string): InstalledExternalPluginRecord | undefined {
      const row = db.select().from(installedPlugins).where(eq(installedPlugins.id, id)).get();
      return row ? mapInstalledRow(row) : undefined;
    },

    upsertInstalled(record: InstalledExternalPluginRecord): InstalledExternalPluginRecord {
      const validated = installedExternalPluginSchema.parse({
        id: record.id,
        manifest: record.manifest,
        source: record.source,
        grantedPermissions: record.grantedPermissions,
        packageDigest: record.packageDigest ?? '',
        trustLevel: record.trustLevel ?? record.manifest.trustLevel ?? 'sandboxed',
        trustedApprovedAt: record.trustedApprovedAt ?? null,
        trustedApprovedDigest: record.trustedApprovedDigest ?? null,
        installedAt: record.installedAt,
        updatedAt: record.updatedAt,
      });
      const values = {
        id: validated.id,
        manifestJson: JSON.stringify(validated.manifest),
        sourceJson: JSON.stringify(validated.source),
        grantedPermissionsJson: JSON.stringify(validated.grantedPermissions),
        installDir: record.installDir,
        packageDigest: validated.packageDigest,
        trustLevel: validated.trustLevel,
        trustedApprovedAt: validated.trustedApprovedAt ?? null,
        trustedApprovedDigest: validated.trustedApprovedDigest ?? null,
        installedAt: validated.installedAt,
        updatedAt: validated.updatedAt,
      };
      db.insert(installedPlugins)
        .values(values)
        .onConflictDoUpdate({
          target: installedPlugins.id,
          set: {
            manifestJson: values.manifestJson,
            sourceJson: values.sourceJson,
            grantedPermissionsJson: values.grantedPermissionsJson,
            installDir: values.installDir,
            packageDigest: values.packageDigest,
            trustLevel: values.trustLevel,
            trustedApprovedAt: values.trustedApprovedAt,
            trustedApprovedDigest: values.trustedApprovedDigest,
            updatedAt: values.updatedAt,
          },
        })
        .run();
      return { ...validated, installDir: record.installDir };
    },

    deleteInstalled(id: string): boolean {
      const result = db.delete(installedPlugins).where(eq(installedPlugins.id, id)).run();
      return result.changes > 0;
    },

    listStorage(pluginId: string, scopeKey: string, prefix?: string): PluginStorageRow[] {
      const conditions = [
        eq(pluginStorage.pluginId, pluginId),
        eq(pluginStorage.scopeKey, scopeKey),
      ];
      if (prefix) {
        conditions.push(gte(pluginStorage.itemKey, prefix));
        const upper = nextPrefixBound(prefix);
        if (upper !== undefined) {
          conditions.push(lt(pluginStorage.itemKey, upper));
        }
      }
      return db
        .select({
          pluginId: pluginStorage.pluginId,
          scopeKey: pluginStorage.scopeKey,
          itemKey: pluginStorage.itemKey,
          valueJson: pluginStorage.valueJson,
          updatedAt: pluginStorage.updatedAt,
        })
        .from(pluginStorage)
        .where(and(...conditions))
        .orderBy(asc(pluginStorage.itemKey))
        .all();
    },

    getStorageItem(
      pluginId: string,
      scopeKey: string,
      itemKey: string,
    ): PluginStorageRow | undefined {
      return db
        .select({
          pluginId: pluginStorage.pluginId,
          scopeKey: pluginStorage.scopeKey,
          itemKey: pluginStorage.itemKey,
          valueJson: pluginStorage.valueJson,
          updatedAt: pluginStorage.updatedAt,
        })
        .from(pluginStorage)
        .where(
          and(
            eq(pluginStorage.pluginId, pluginId),
            eq(pluginStorage.scopeKey, scopeKey),
            eq(pluginStorage.itemKey, itemKey),
          ),
        )
        .get();
    },

    countStorageItems(pluginId: string, scopeKey: string): number {
      const row = db
        .select({ total: count() })
        .from(pluginStorage)
        .where(and(eq(pluginStorage.pluginId, pluginId), eq(pluginStorage.scopeKey, scopeKey)))
        .get();
      return row?.total ?? 0;
    },

    putStorageItem(row: PluginStorageRow): PluginStorageRow {
      db.insert(pluginStorage)
        .values(row)
        .onConflictDoUpdate({
          target: [pluginStorage.pluginId, pluginStorage.scopeKey, pluginStorage.itemKey],
          set: {
            valueJson: row.valueJson,
            updatedAt: row.updatedAt,
          },
        })
        .run();
      return row;
    },

    deleteStorageItem(pluginId: string, scopeKey: string, itemKey: string): boolean {
      const result = db
        .delete(pluginStorage)
        .where(
          and(
            eq(pluginStorage.pluginId, pluginId),
            eq(pluginStorage.scopeKey, scopeKey),
            eq(pluginStorage.itemKey, itemKey),
          ),
        )
        .run();
      return result.changes > 0;
    },

    clearPluginStorage(pluginId: string): number {
      const result = db.delete(pluginStorage).where(eq(pluginStorage.pluginId, pluginId)).run();
      return result.changes;
    },
  };
}
