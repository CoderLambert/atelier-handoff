/**
 * @file 定义已安装外部插件与通用插件 KV 存储的 Drizzle 表结构。
 * @implementation 与 v31 SQLite STRICT 迁移保持逐列一致，支持 Tier 1/Tier 2 信任元数据持久化与按作用域隔离读写。
 * @updated 2026-12-17T03:50:00-08:00
 */
import { primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const installedPlugins = sqliteTable('installed_plugins', {
  id: text('id').primaryKey().notNull(),
  manifestJson: text('manifest_json').notNull(),
  sourceJson: text('source_json').notNull(),
  grantedPermissionsJson: text('granted_permissions_json').notNull(),
  installDir: text('install_dir').notNull(),
  packageDigest: text('package_digest').notNull().default(''),
  trustLevel: text('trust_level').notNull().default('sandboxed'),
  trustedApprovedAt: text('trusted_approved_at'),
  trustedApprovedDigest: text('trusted_approved_digest'),
  installedAt: text('installed_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const pluginStorage = sqliteTable(
  'plugin_storage',
  {
    pluginId: text('plugin_id').notNull(),
    scopeKey: text('scope_key').notNull(),
    itemKey: text('item_key').notNull(),
    valueJson: text('value_json').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.pluginId, table.scopeKey, table.itemKey] })],
);
