/**
 * @file 初始化 API Studio SQLite 数据库 PRAGMA、表结构、FTS5 虚表与版本迁移。
 * @implementation 启用 WAL 模式与外键约束，按 user_version 原子执行 v1->v2->v3 表结构与列补齐迁移。
 * @updated 2026-12-26T19:45:00-08:00
 */
import type { DatabaseSync } from 'node:sqlite';
import { API_STUDIO_DB_SCHEMA_VERSION } from './types.js';

export function initializeApiStudioSchema(db: DatabaseSync): void {
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  const versionRow = db.prepare('PRAGMA user_version').get() as
    | { user_version?: number }
    | undefined;
  const currentVersion = Number(versionRow?.user_version ?? 0);
  if (currentVersion < API_STUDIO_DB_SCHEMA_VERSION) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        version TEXT,
        description TEXT NOT NULL DEFAULT '',
        meta_json TEXT NOT NULL DEFAULT '{}',
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        parent_id TEXT,
        name TEXT NOT NULL,
        source_json TEXT,
        defaults_json TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_folders_collection ON folders(collection_id, sort_order);

      CREATE TABLE IF NOT EXISTS endpoints (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        folder_id TEXT,
        method TEXT NOT NULL,
        url TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        tags_json TEXT NOT NULL DEFAULT '[]',
        cases_summary_json TEXT NOT NULL DEFAULT '[]',
        has_response_schema INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        definition_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_endpoints_collection ON endpoints(collection_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_endpoints_method ON endpoints(collection_id, method);

      CREATE VIRTUAL TABLE IF NOT EXISTS endpoints_fts USING fts5(
        endpoint_id UNINDEXED,
        collection_id UNINDEXED,
        name,
        method,
        url,
        description,
        tags,
        tokenize = 'unicode61'
      );

      CREATE TABLE IF NOT EXISTS environments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS kv_meta (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS request_history (
        id TEXT PRIMARY KEY,
        endpoint_id TEXT,
        method TEXT NOT NULL,
        url TEXT NOT NULL,
        status INTEGER,
        duration_ms INTEGER,
        entry_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_history_created ON request_history(created_at DESC);
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (currentVersion < 2) {
        db.exec(`
          CREATE TABLE IF NOT EXISTS schemas (
            id TEXT PRIMARY KEY,
            collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            folder_path TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            root_type TEXT NOT NULL DEFAULT 'object',
            schema_json TEXT NOT NULL,
            source_json TEXT,
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL,
            UNIQUE(collection_id, name)
          );
          CREATE INDEX IF NOT EXISTS idx_schemas_collection ON schemas(collection_id, sort_order);

          CREATE VIRTUAL TABLE IF NOT EXISTS schemas_fts USING fts5(
            schema_id UNINDEXED,
            collection_id UNINDEXED,
            name,
            folder_path,
            description,
            tokenize = 'unicode61'
          );
        `);
      }
      const folderCols = db.prepare('PRAGMA table_info(folders)').all() as Array<{
        name?: string;
      }>;
      if (!folderCols.some((c) => c.name === 'defaults_json')) {
        db.exec('ALTER TABLE folders ADD COLUMN defaults_json TEXT;');
      }
      db.exec(`PRAGMA user_version = ${API_STUDIO_DB_SCHEMA_VERSION};`);
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw err;
    }
  }
}
