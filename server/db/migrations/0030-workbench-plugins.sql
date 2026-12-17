CREATE TABLE IF NOT EXISTS installed_plugins (
  id TEXT PRIMARY KEY NOT NULL,
  manifest_json TEXT NOT NULL,
  source_json TEXT NOT NULL,
  granted_permissions_json TEXT NOT NULL,
  install_dir TEXT NOT NULL,
  installed_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS plugin_storage (
  plugin_id TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  item_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (plugin_id, scope_key, item_key)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_plugin_storage_plugin_scope
  ON plugin_storage(plugin_id, scope_key, updated_at DESC);

PRAGMA user_version=30;
