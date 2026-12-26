/**
 * @file 实现 API Studio Worker 侧嵌入式 SQLite + FTS5 单一真相源存储引擎。
 * @implementation 基于 Node 24 内置 node:sqlite（WAL 模式 + 外键约束 + FTS5 全文索引），提供集合/目录/接口/环境/历史的 ACID 事务持久化、毫秒级 BM25 接口检索、安全 FTS5 查询转义与按需单接口读取。
 * @updated 2026-12-26T00:38:00-06:00
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  findSchemaUsages,
  inferSchemaRootType,
  rewriteSchemaRefs,
} from '../../shared/data-models.js';
import type {
  ApiCollection,
  ApiDataModel,
  ApiEndpoint,
  ApiEnvironment,
  ApiFolder,
  ApifoxConfig,
  CollectionIndexPayload,
  CollectionSummary,
  CookieJarEntry,
  DataModelIndexItem,
  EndpointIndexItem,
  SchemaUsageRef,
  HistoryEntry,
  HttpMethod,
} from '../../shared/types.js';
import { MAX_HISTORY_ENTRIES } from '../../shared/types.js';

export const API_STUDIO_DB_SCHEMA_VERSION = 3;

export interface FtsEndpointSearchHit {
  collectionId: string;
  collectionName: string;
  endpointId: string;
  name: string;
  method: HttpMethod;
  url: string;
  description?: string;
  hasResponseSchema: boolean;
}

export interface FtsSchemaSearchHit {
  schemaId: string;
  collectionId: string;
  collectionName: string;
  name: string;
  folderPath?: string;
  rootType: string;
  description?: string;
}

export interface ApiStudioDb {
  readonly dbPath: string;
  isEmpty(): boolean;
  hasMigratedFromKv(): boolean;
  markMigratedFromKv(): void;
  listCollectionSummaries(): CollectionSummary[];
  getCollectionIndex(collectionId: string): CollectionIndexPayload | null;
  getFullCollection(collectionId: string): ApiCollection | null;
  loadAllFullCollections(): ApiCollection[];
  upsertCollection(collection: ApiCollection): void;
  replaceCollectionFolders(collectionId: string, folders: ApiFolder[]): void;
  updateCollectionMeta(
    collectionId: string,
    patch: {
      name?: string;
      version?: string;
      description?: string;
      servers?: ApiCollection['servers'];
      defaults?: ApiCollection['defaults'];
      wsSessions?: ApiCollection['wsSessions'];
      source?: ApiCollection['source'];
      updatedAt?: string;
    },
  ): void;
  deleteCollection(collectionId: string): boolean;
  getEndpoint(endpointId: string): {
    collectionId: string;
    collectionName: string;
    endpoint: ApiEndpoint;
  } | null;
  upsertEndpoint(collectionId: string, endpoint: ApiEndpoint): void;
  deleteEndpoint(collectionId: string, endpointId: string): boolean;
  searchEndpointsFts(options: {
    query?: string;
    collectionId?: string;
    method?: string;
    limit?: number;
  }): FtsEndpointSearchHit[];
  listSchemas(collectionId: string): DataModelIndexItem[];
  getSchema(schemaId: string): {
    collectionId: string;
    collectionName: string;
    schema: ApiDataModel;
  } | null;
  getSchemaByName(collectionId: string, name: string): ApiDataModel | null;
  getSchemaMapForCollection(collectionId: string): Record<string, Record<string, unknown>>;
  upsertSchema(
    collectionId: string,
    model: ApiDataModel,
  ): { renamedFrom?: string; rewrittenEndpoints: number; rewrittenSchemas: number };
  deleteSchema(collectionId: string, schemaId: string): boolean;
  getSchemaUsages(collectionId: string, schemaName: string): SchemaUsageRef[];
  searchSchemasFts(options: {
    query?: string;
    collectionId?: string;
    limit?: number;
  }): FtsSchemaSearchHit[];
  listEnvironments(): ApiEnvironment[];
  replaceEnvironments(environments: readonly ApiEnvironment[]): void;
  getMeta<T>(key: string): T | null;
  setMeta(key: string, value: unknown): void;
  listHistory(limit?: number): HistoryEntry[];
  appendHistory(entry: HistoryEntry): void;
  replaceHistory(entries: readonly HistoryEntry[]): void;
  clearHistory(): void;
  replaceAllState(input: {
    collections: readonly ApiCollection[];
    environments: readonly ApiEnvironment[];
    activeEnvironmentId: string | null;
    activeCollectionId?: string | null;
    apifoxConfig?: ApifoxConfig;
    cookieJar?: readonly CookieJarEntry[];
    history?: readonly HistoryEntry[];
  }): void;
  close(): void;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Safely converts an arbitrary user/Agent search string (which may contain REST path syntax
 * like `/repos/{owner}/{repo}/issues` or `v3:beta`) into a valid FTS5 MATCH expression.
 * Returns null when no alphanumeric/CJK tokens exist (caller falls back to LIKE).
 */
export function buildSafeFtsQuery(rawQuery: string): string | null {
  const tokens = rawQuery
    .trim()
    .split(/[^a-zA-Z0-9_\u4e00-\u9fff]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 12);
  if (tokens.length === 0) return null;
  return tokens.map((tok) => `"${tok.replace(/"/g, '""')}"*`).join(' AND ');
}

function extractEndpointTags(ep: ApiEndpoint): string[] {
  return Array.isArray(ep.docMeta?.tags)
    ? ep.docMeta.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : [];
}

function toEndpointIndexItem(ep: ApiEndpoint): EndpointIndexItem {
  const tags = extractEndpointTags(ep);
  const cases = Array.isArray(ep.cases)
    ? ep.cases.map((c) => ({ id: c.id, name: c.name }))
    : undefined;
  return {
    id: ep.id,
    folderId: ep.folderId ?? null,
    name: ep.name,
    method: ep.method,
    url: ep.url,
    ...(ep.description ? { description: ep.description.slice(0, 160) } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    hasResponseSchema: Boolean(ep.responseSchema),
    ...(cases && cases.length > 0 ? { caseCount: cases.length, cases } : {}),
    updatedAt: ep.updatedAt,
  };
}

export function openApiStudioDb(dbPath: string): ApiStudioDb {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(dbPath);
  let closed = false;

  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
    db.exec('PRAGMA foreign_keys = ON;');

    const versionRow = db.prepare('PRAGMA user_version').get() as
      { user_version?: number } | undefined;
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
  } catch (initErr) {
    try {
      db.close();
    } catch {
      /* ignore */
    }
    throw initErr;
  }

  function runInTransaction<T>(fn: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* Ignore rollback errors when connection is already closed. */
      }
      throw error;
    }
  }

  function loadFoldersForCollection(collectionId: string): ApiFolder[] {
    const rows = db
      .prepare(
        'SELECT id, name, parent_id, source_json, defaults_json FROM folders WHERE collection_id = ? ORDER BY sort_order ASC',
      )
      .all(collectionId) as Array<{
      id: string;
      name: string;
      parent_id: string | null;
      source_json: string | null;
      defaults_json: string | null;
    }>;
    return rows.map((r) => {
      const source = r.source_json ? safeJsonParse(r.source_json, undefined) : undefined;
      const defaults = r.defaults_json ? safeJsonParse(r.defaults_json, undefined) : undefined;
      return {
        id: r.id,
        name: r.name,
        ...(r.parent_id !== null ? { parentId: r.parent_id } : { parentId: null }),
        ...(defaults ? { defaults } : {}),
        ...(source ? { source } : {}),
      };
    });
  }

  function buildCollectionSummaryFromRow(row: {
    id: string;
    name: string;
    version: string | null;
    description: string;
    meta_json: string;
    updated_at: string;
    endpoint_count?: number;
  }): CollectionSummary {
    const meta = safeJsonParse<{
      servers?: ApiCollection['servers'];
      defaults?: ApiCollection['defaults'];
      wsSessions?: ApiCollection['wsSessions'];
      source?: ApiCollection['source'];
    }>(row.meta_json, {});
    const folders = loadFoldersForCollection(row.id);
    const endpointCount =
      typeof row.endpoint_count === 'number'
        ? row.endpoint_count
        : Number(
            (
              db
                .prepare('SELECT COUNT(*) AS cnt FROM endpoints WHERE collection_id = ?')
                .get(row.id) as { cnt?: number } | undefined
            )?.cnt ?? 0,
          );
    return {
      id: row.id,
      name: row.name,
      ...(row.version ? { version: row.version } : {}),
      ...(row.description ? { description: row.description } : {}),
      ...(meta.servers ? { servers: meta.servers } : {}),
      ...(meta.defaults ? { defaults: meta.defaults } : {}),
      folders,
      ...(meta.wsSessions ? { wsSessions: meta.wsSessions } : {}),
      ...(meta.source ? { source: meta.source } : {}),
      endpointCount,
      schemaCount: Number(
        (
          db.prepare('SELECT COUNT(*) AS cnt FROM schemas WHERE collection_id = ?').get(row.id) as
            { cnt?: number } | undefined
        )?.cnt ?? 0,
      ),
      updatedAt: row.updated_at,
    };
  }

  function upsertCollectionInternal(collection: ApiCollection, sortOrder?: number): void {
    const existingOrderRow = db
      .prepare('SELECT sort_order FROM collections WHERE id = ?')
      .get(collection.id) as { sort_order?: number } | undefined;
    const resolvedOrder =
      sortOrder !== undefined
        ? sortOrder
        : existingOrderRow?.sort_order !== undefined
          ? existingOrderRow.sort_order
          : Number(
              (
                db
                  .prepare(
                    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM collections',
                  )
                  .get() as { next_order?: number } | undefined
              )?.next_order ?? 0,
            );

    const metaJson = JSON.stringify({
      ...(collection.servers ? { servers: collection.servers } : {}),
      ...(collection.defaults ? { defaults: collection.defaults } : {}),
      ...(collection.wsSessions ? { wsSessions: collection.wsSessions } : {}),
      ...(collection.source ? { source: collection.source } : {}),
    });

    db.prepare(
      `INSERT INTO collections (id, name, version, description, meta_json, sort_order, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         version = excluded.version,
         description = excluded.description,
         meta_json = excluded.meta_json,
         sort_order = excluded.sort_order,
         updated_at = excluded.updated_at`,
    ).run(
      collection.id,
      collection.name,
      collection.version ?? null,
      collection.description ?? '',
      metaJson,
      resolvedOrder,
      collection.updatedAt || new Date().toISOString(),
    );

    db.prepare('DELETE FROM folders WHERE collection_id = ?').run(collection.id);
    db.prepare('DELETE FROM endpoints WHERE collection_id = ?').run(collection.id);
    db.prepare('DELETE FROM endpoints_fts WHERE collection_id = ?').run(collection.id);

    const insertFolder = db.prepare(
      'INSERT INTO folders (id, collection_id, parent_id, name, source_json, defaults_json, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    collection.folders.forEach((folder, idx) => {
      insertFolder.run(
        folder.id,
        collection.id,
        folder.parentId ?? null,
        folder.name,
        folder.source ? JSON.stringify(folder.source) : null,
        folder.defaults ? JSON.stringify(folder.defaults) : null,
        idx,
      );
    });

    const insertEndpoint = db.prepare(
      `INSERT INTO endpoints (
        id, collection_id, folder_id, method, url, name, description,
        tags_json, cases_summary_json, has_response_schema, sort_order, definition_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertFts = db.prepare(
      `INSERT INTO endpoints_fts (endpoint_id, collection_id, name, method, url, description, tags)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );

    collection.endpoints.forEach((ep, idx) => {
      const tags = extractEndpointTags(ep);
      const casesSummary = Array.isArray(ep.cases)
        ? ep.cases.map((c) => ({ id: c.id, name: c.name }))
        : [];
      insertEndpoint.run(
        ep.id,
        collection.id,
        ep.folderId ?? null,
        ep.method,
        ep.url,
        ep.name,
        ep.description ?? '',
        JSON.stringify(tags),
        JSON.stringify(casesSummary),
        ep.responseSchema ? 1 : 0,
        idx,
        JSON.stringify(ep),
        ep.updatedAt || new Date().toISOString(),
      );
      insertFts.run(
        ep.id,
        collection.id,
        ep.name,
        ep.method,
        ep.url,
        ep.description ?? '',
        tags.join(' '),
      );
    });

    if (collection.schemas !== undefined) {
      db.prepare('DELETE FROM schemas WHERE collection_id = ?').run(collection.id);
      db.prepare('DELETE FROM schemas_fts WHERE collection_id = ?').run(collection.id);
      const deleteSchemaFtsById = db.prepare('DELETE FROM schemas_fts WHERE schema_id = ?');
      const insertSchema = db.prepare(
        `INSERT OR REPLACE INTO schemas (
          id, collection_id, name, folder_path, description, root_type, schema_json, source_json, sort_order, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const insertSchemaFts = db.prepare(
        `INSERT INTO schemas_fts (schema_id, collection_id, name, folder_path, description)
         VALUES (?, ?, ?, ?, ?)`,
      );
      const seenNames = new Set<string>();
      collection.schemas.forEach((model, idx) => {
        const cleanName = model.name.trim();
        if (!cleanName || seenNames.has(cleanName)) return;
        seenNames.add(cleanName);
        const rootType = inferSchemaRootType(model.schema);
        // Clean any cross-collection FTS row if INSERT OR REPLACE overwrites a schema with the same ID
        deleteSchemaFtsById.run(model.id);
        insertSchema.run(
          model.id,
          collection.id,
          cleanName,
          model.folderPath ?? '',
          model.description ?? '',
          rootType,
          JSON.stringify(model.schema ?? {}),
          model.source ? JSON.stringify(model.source) : null,
          idx,
          model.updatedAt || new Date().toISOString(),
        );
        insertSchemaFts.run(
          model.id,
          collection.id,
          cleanName,
          model.folderPath ?? '',
          model.description ?? '',
        );
      });
    }
  }

  return {
    dbPath,

    isEmpty(): boolean {
      const row = db.prepare('SELECT COUNT(*) AS cnt FROM collections').get() as
        { cnt?: number } | undefined;
      return Number(row?.cnt ?? 0) === 0;
    },

    hasMigratedFromKv(): boolean {
      const row = db
        .prepare("SELECT value_json FROM kv_meta WHERE key = 'migratedFromKv'")
        .get() as { value_json?: string } | undefined;
      return safeJsonParse<boolean>(row?.value_json, false) === true;
    },

    markMigratedFromKv(): void {
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO kv_meta (key, value_json, updated_at) VALUES ('migratedFromKv', 'true', ?)
         ON CONFLICT(key) DO UPDATE SET value_json = 'true', updated_at = excluded.updated_at`,
      ).run(now);
    },

    listCollectionSummaries(): CollectionSummary[] {
      const rows = db
        .prepare(
          `SELECT c.id, c.name, c.version, c.description, c.meta_json, c.updated_at,
                  (SELECT COUNT(*) FROM endpoints e WHERE e.collection_id = c.id) AS endpoint_count
           FROM collections c
           ORDER BY c.sort_order ASC, c.updated_at DESC`,
        )
        .all() as Array<{
        id: string;
        name: string;
        version: string | null;
        description: string;
        meta_json: string;
        updated_at: string;
        endpoint_count: number;
      }>;
      return rows.map((row) => buildCollectionSummaryFromRow(row));
    },

    getCollectionIndex(collectionId: string): CollectionIndexPayload | null {
      const row = db
        .prepare(
          `SELECT c.id, c.name, c.version, c.description, c.meta_json, c.updated_at,
                  (SELECT COUNT(*) FROM endpoints e WHERE e.collection_id = c.id) AS endpoint_count
           FROM collections c WHERE c.id = ?`,
        )
        .get(collectionId) as
        | {
            id: string;
            name: string;
            version: string | null;
            description: string;
            meta_json: string;
            updated_at: string;
            endpoint_count: number;
          }
        | undefined;
      if (!row) return null;

      const summary = buildCollectionSummaryFromRow(row);
      const epRows = db
        .prepare(
          `SELECT id, folder_id, name, method, url, description, tags_json, cases_summary_json,
                  has_response_schema, updated_at
           FROM endpoints
           WHERE collection_id = ?
           ORDER BY sort_order ASC`,
        )
        .all(collectionId) as Array<{
        id: string;
        folder_id: string | null;
        name: string;
        method: HttpMethod;
        url: string;
        description: string;
        tags_json: string;
        cases_summary_json: string;
        has_response_schema: number;
        updated_at: string;
      }>;

      const endpoints: EndpointIndexItem[] = epRows.map((r) => {
        const tags = safeJsonParse<string[]>(r.tags_json, []);
        const cases = safeJsonParse<Array<{ id: string; name: string }>>(r.cases_summary_json, []);
        return {
          id: r.id,
          folderId: r.folder_id,
          name: r.name,
          method: r.method,
          url: r.url,
          ...(r.description ? { description: r.description.slice(0, 160) } : {}),
          ...(tags.length > 0 ? { tags } : {}),
          hasResponseSchema: r.has_response_schema === 1,
          ...(cases.length > 0 ? { caseCount: cases.length, cases } : {}),
          updatedAt: r.updated_at,
        };
      });

      const schemaRows = db
        .prepare(
          `SELECT id, collection_id, name, folder_path, description, root_type, updated_at
           FROM schemas
           WHERE collection_id = ?
           ORDER BY sort_order ASC, name ASC`,
        )
        .all(collectionId) as Array<{
        id: string;
        collection_id: string;
        name: string;
        folder_path: string;
        description: string;
        root_type: string;
        updated_at: string;
      }>;
      const schemas: DataModelIndexItem[] = schemaRows.map((r) => ({
        id: r.id,
        collectionId: r.collection_id,
        name: r.name,
        ...(r.folder_path ? { folderPath: r.folder_path } : {}),
        ...(r.description ? { description: r.description.slice(0, 160) } : {}),
        rootType: r.root_type || 'object',
        updatedAt: r.updated_at,
      }));
      return { collection: summary, endpoints, schemas };
    },

    getFullCollection(collectionId: string): ApiCollection | null {
      const row = db
        .prepare(
          'SELECT id, name, version, description, meta_json, updated_at FROM collections WHERE id = ?',
        )
        .get(collectionId) as
        | {
            id: string;
            name: string;
            version: string | null;
            description: string;
            meta_json: string;
            updated_at: string;
          }
        | undefined;
      if (!row) return null;
      const summary = buildCollectionSummaryFromRow(row);
      const epRows = db
        .prepare(
          'SELECT definition_json FROM endpoints WHERE collection_id = ? ORDER BY sort_order ASC',
        )
        .all(collectionId) as Array<{ definition_json: string }>;
      const endpoints = epRows
        .map((r) => safeJsonParse<ApiEndpoint | null>(r.definition_json, null))
        .filter((ep): ep is ApiEndpoint => ep !== null);
      return {
        id: summary.id,
        name: summary.name,
        ...(summary.version ? { version: summary.version } : {}),
        ...(summary.description ? { description: summary.description } : {}),
        ...(summary.servers ? { servers: summary.servers } : {}),
        ...(summary.defaults ? { defaults: summary.defaults } : {}),
        folders: summary.folders,
        endpoints,
        ...(() => {
          const sRows = db
            .prepare(
              `SELECT id, collection_id, name, folder_path, description, schema_json, source_json, updated_at
               FROM schemas
               WHERE collection_id = ?
               ORDER BY sort_order ASC, name ASC`,
            )
            .all(collectionId) as Array<{
            id: string;
            collection_id: string;
            name: string;
            folder_path: string;
            description: string;
            schema_json: string;
            source_json: string | null;
            updated_at: string;
          }>;
          const loadedSchemas: ApiDataModel[] = sRows.map((r) => ({
            id: r.id,
            collectionId: r.collection_id,
            name: r.name,
            ...(r.folder_path ? { folderPath: r.folder_path } : {}),
            ...(r.description ? { description: r.description } : {}),
            schema: safeJsonParse<Record<string, unknown>>(r.schema_json, {
              type: 'object',
              properties: {},
            }),
            ...(r.source_json ? { source: safeJsonParse(r.source_json, undefined) } : {}),
            updatedAt: r.updated_at,
          }));
          return loadedSchemas.length > 0 ? { schemas: loadedSchemas } : {};
        })(),
        ...(summary.wsSessions ? { wsSessions: summary.wsSessions } : {}),
        ...(summary.source ? { source: summary.source } : {}),
        updatedAt: summary.updatedAt,
      };
    },

    loadAllFullCollections(): ApiCollection[] {
      const rows = db
        .prepare('SELECT id FROM collections ORDER BY sort_order ASC, updated_at DESC')
        .all() as Array<{ id: string }>;
      const results: ApiCollection[] = [];
      for (const row of rows) {
        const col = this.getFullCollection(row.id);
        if (col) results.push(col);
      }
      return results;
    },

    upsertCollection(collection: ApiCollection): void {
      runInTransaction(() => {
        upsertCollectionInternal(collection);
      });
    },

    replaceCollectionFolders(collectionId: string, folders: ApiFolder[]): void {
      runInTransaction(() => {
        db.prepare('DELETE FROM folders WHERE collection_id = ?').run(collectionId);
        const insertFolder = db.prepare(
          'INSERT INTO folders (id, collection_id, parent_id, name, source_json, defaults_json, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
        );
        folders.forEach((folder, idx) => {
          insertFolder.run(
            folder.id,
            collectionId,
            folder.parentId ?? null,
            folder.name,
            folder.source ? JSON.stringify(folder.source) : null,
            folder.defaults ? JSON.stringify(folder.defaults) : null,
            idx,
          );
        });
        db.prepare('UPDATE collections SET updated_at = ? WHERE id = ?').run(
          new Date().toISOString(),
          collectionId,
        );
      });
    },

    updateCollectionMeta(collectionId, patch): void {
      runInTransaction(() => {
        const row = db
          .prepare(
            'SELECT name, version, description, meta_json, updated_at FROM collections WHERE id = ?',
          )
          .get(collectionId) as
          | {
              name: string;
              version: string | null;
              description: string;
              meta_json: string;
              updated_at: string;
            }
          | undefined;
        if (!row) return;
        const currentMeta = safeJsonParse<Record<string, unknown>>(row.meta_json, {});
        const nextMeta: Record<string, unknown> = { ...currentMeta };
        if ('servers' in patch) {
          if (patch.servers) nextMeta.servers = patch.servers;
          else delete nextMeta.servers;
        }
        if ('defaults' in patch) {
          if (patch.defaults) nextMeta.defaults = patch.defaults;
          else delete nextMeta.defaults;
        }
        if ('wsSessions' in patch) {
          if (patch.wsSessions) nextMeta.wsSessions = patch.wsSessions;
          else delete nextMeta.wsSessions;
        }
        if ('source' in patch) {
          if (patch.source) nextMeta.source = patch.source;
          else delete nextMeta.source;
        }
        db.prepare(
          `UPDATE collections
           SET name = ?, version = ?, description = ?, meta_json = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          patch.name ?? row.name,
          patch.version !== undefined ? patch.version : row.version,
          patch.description !== undefined ? patch.description : row.description,
          JSON.stringify(nextMeta),
          patch.updatedAt ?? new Date().toISOString(),
          collectionId,
        );
      });
    },

    deleteCollection(collectionId: string): boolean {
      return runInTransaction(() => {
        db.prepare('DELETE FROM endpoints_fts WHERE collection_id = ?').run(collectionId);
        db.prepare('DELETE FROM schemas_fts WHERE collection_id = ?').run(collectionId);
        const res = db.prepare('DELETE FROM collections WHERE id = ?').run(collectionId);
        return Number(res.changes ?? 0) > 0;
      });
    },

    getEndpoint(endpointId: string) {
      const row = db
        .prepare(
          `SELECT e.collection_id, c.name AS collection_name, e.definition_json
           FROM endpoints e
           JOIN collections c ON c.id = e.collection_id
           WHERE e.id = ?`,
        )
        .get(endpointId) as
        { collection_id: string; collection_name: string; definition_json: string } | undefined;
      if (!row) return null;
      const endpoint = safeJsonParse<ApiEndpoint | null>(row.definition_json, null);
      if (!endpoint) return null;
      return {
        collectionId: row.collection_id,
        collectionName: row.collection_name,
        endpoint,
      };
    },

    upsertEndpoint(collectionId: string, endpoint: ApiEndpoint): void {
      runInTransaction(() => {
        const existingOwner = db
          .prepare('SELECT collection_id, sort_order FROM endpoints WHERE id = ?')
          .get(endpoint.id) as { collection_id?: string; sort_order?: number } | undefined;
        if (existingOwner?.collection_id && existingOwner.collection_id !== collectionId) {
          throw new Error(
            `Endpoint "${endpoint.id}" already belongs to collection "${existingOwner.collection_id}".`,
          );
        }
        const existingOrderRow =
          existingOwner?.collection_id === collectionId ? existingOwner : undefined;
        const sortOrder =
          existingOrderRow?.sort_order !== undefined
            ? existingOrderRow.sort_order
            : Number(
                (
                  db
                    .prepare(
                      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM endpoints WHERE collection_id = ?',
                    )
                    .get(collectionId) as { next_order?: number } | undefined
                )?.next_order ?? 0,
              );
        const tags = extractEndpointTags(endpoint);
        const casesSummary = Array.isArray(endpoint.cases)
          ? endpoint.cases.map((c) => ({ id: c.id, name: c.name }))
          : [];
        const updatedAt = endpoint.updatedAt || new Date().toISOString();

        db.prepare(
          `INSERT INTO endpoints (
             id, collection_id, folder_id, method, url, name, description,
             tags_json, cases_summary_json, has_response_schema, sort_order, definition_json, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             collection_id = excluded.collection_id,
             folder_id = excluded.folder_id,
             method = excluded.method,
             url = excluded.url,
             name = excluded.name,
             description = excluded.description,
             tags_json = excluded.tags_json,
             cases_summary_json = excluded.cases_summary_json,
             has_response_schema = excluded.has_response_schema,
             sort_order = excluded.sort_order,
             definition_json = excluded.definition_json,
             updated_at = excluded.updated_at`,
        ).run(
          endpoint.id,
          collectionId,
          endpoint.folderId ?? null,
          endpoint.method,
          endpoint.url,
          endpoint.name,
          endpoint.description ?? '',
          JSON.stringify(tags),
          JSON.stringify(casesSummary),
          endpoint.responseSchema ? 1 : 0,
          sortOrder,
          JSON.stringify(endpoint),
          updatedAt,
        );

        db.prepare('DELETE FROM endpoints_fts WHERE endpoint_id = ? AND collection_id = ?').run(
          endpoint.id,
          collectionId,
        );
        db.prepare(
          `INSERT INTO endpoints_fts (endpoint_id, collection_id, name, method, url, description, tags)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          endpoint.id,
          collectionId,
          endpoint.name,
          endpoint.method,
          endpoint.url,
          endpoint.description ?? '',
          tags.join(' '),
        );

        db.prepare('UPDATE collections SET updated_at = ? WHERE id = ?').run(
          updatedAt,
          collectionId,
        );
      });
    },

    deleteEndpoint(collectionId: string, endpointId: string): boolean {
      return runInTransaction(() => {
        db.prepare('DELETE FROM endpoints_fts WHERE endpoint_id = ? AND collection_id = ?').run(
          endpointId,
          collectionId,
        );
        const res = db
          .prepare('DELETE FROM endpoints WHERE id = ? AND collection_id = ?')
          .run(endpointId, collectionId);
        return Number(res.changes ?? 0) > 0;
      });
    },

    searchEndpointsFts(options): FtsEndpointSearchHit[] {
      const query = (options.query ?? '').trim();
      const collectionId = (options.collectionId ?? '').trim();
      const method = (options.method ?? '').trim().toUpperCase();
      const limit = Math.max(1, Math.min(200, options.limit ?? 100));

      const ftsExpr = query ? buildSafeFtsQuery(query) : null;

      if (ftsExpr) {
        const conditions = ['endpoints_fts MATCH ?'];
        const params: Array<string | number> = [ftsExpr];
        if (collectionId) {
          conditions.push('(c.id = ? OR c.name = ?)');
          params.push(collectionId, collectionId);
        }
        if (method) {
          conditions.push('e.method = ?');
          params.push(method);
        }
        params.push(limit);

        const rows = db
          .prepare(
            `SELECT e.collection_id, c.name AS collection_name, e.id AS endpoint_id,
                    e.name, e.method, e.url, e.description, e.has_response_schema
             FROM endpoints_fts
             JOIN endpoints e ON e.id = endpoints_fts.endpoint_id AND e.collection_id = endpoints_fts.collection_id
             JOIN collections c ON c.id = e.collection_id
             WHERE ${conditions.join(' AND ')}
             ORDER BY bm25(endpoints_fts) ASC, e.sort_order ASC
             LIMIT ?`,
          )
          .all(...params) as Array<{
          collection_id: string;
          collection_name: string;
          endpoint_id: string;
          name: string;
          method: HttpMethod;
          url: string;
          description: string;
          has_response_schema: number;
        }>;

        if (rows.length > 0) {
          return rows.map((r) => ({
            collectionId: r.collection_id,
            collectionName: r.collection_name,
            endpointId: r.endpoint_id,
            name: r.name,
            method: r.method,
            url: r.url,
            ...(r.description ? { description: r.description } : {}),
            hasResponseSchema: r.has_response_schema === 1,
          }));
        }
      }

      // Fallback: no query, punctuation-only query, or FTS missed substring -> LIKE filter
      const conditions: string[] = [];
      const params: Array<string | number> = [];
      if (collectionId) {
        conditions.push('(c.id = ? OR c.name = ?)');
        params.push(collectionId, collectionId);
      }
      if (method) {
        conditions.push('e.method = ?');
        params.push(method);
      }
      if (query) {
        const escapedQuery = query.toLowerCase().replace(/[\\%_]/g, '\\$&');
        const pattern = `%${escapedQuery}%`;
        conditions.push(
          "(LOWER(e.name) LIKE ? ESCAPE '\\' OR LOWER(e.url) LIKE ? ESCAPE '\\' OR LOWER(e.description) LIKE ? ESCAPE '\\')",
        );
        params.push(pattern, pattern, pattern);
      }
      params.push(limit);
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT e.collection_id, c.name AS collection_name, e.id AS endpoint_id,
                  e.name, e.method, e.url, e.description, e.has_response_schema
           FROM endpoints e
           JOIN collections c ON c.id = e.collection_id
           ${whereClause}
           ORDER BY c.sort_order ASC, e.sort_order ASC
           LIMIT ?`,
        )
        .all(...params) as Array<{
        collection_id: string;
        collection_name: string;
        endpoint_id: string;
        name: string;
        method: HttpMethod;
        url: string;
        description: string;
        has_response_schema: number;
      }>;
      return rows.map((r) => ({
        collectionId: r.collection_id,
        collectionName: r.collection_name,
        endpointId: r.endpoint_id,
        name: r.name,
        method: r.method,
        url: r.url,
        ...(r.description ? { description: r.description } : {}),
        hasResponseSchema: r.has_response_schema === 1,
      }));
    },

    listSchemas(collectionId: string): DataModelIndexItem[] {
      const rows = db
        .prepare(
          `SELECT id, collection_id, name, folder_path, description, root_type, updated_at
           FROM schemas
           WHERE collection_id = ?
           ORDER BY sort_order ASC, name ASC`,
        )
        .all(collectionId) as Array<{
        id: string;
        collection_id: string;
        name: string;
        folder_path: string;
        description: string;
        root_type: string;
        updated_at: string;
      }>;
      return rows.map((r) => ({
        id: r.id,
        collectionId: r.collection_id,
        name: r.name,
        ...(r.folder_path ? { folderPath: r.folder_path } : {}),
        ...(r.description ? { description: r.description.slice(0, 160) } : {}),
        rootType: r.root_type || 'object',
        updatedAt: r.updated_at,
      }));
    },

    getSchema(schemaId: string) {
      const row = db
        .prepare(
          `SELECT s.id, s.collection_id, c.name AS collection_name, s.name, s.folder_path, s.description, s.schema_json, s.source_json, s.updated_at
           FROM schemas s
           JOIN collections c ON c.id = s.collection_id
           WHERE s.id = ?`,
        )
        .get(schemaId) as
        | {
            id: string;
            collection_id: string;
            collection_name: string;
            name: string;
            folder_path: string;
            description: string;
            schema_json: string;
            source_json: string | null;
            updated_at: string;
          }
        | undefined;
      if (!row) return null;
      return {
        collectionId: row.collection_id,
        collectionName: row.collection_name,
        schema: {
          id: row.id,
          collectionId: row.collection_id,
          name: row.name,
          ...(row.folder_path ? { folderPath: row.folder_path } : {}),
          ...(row.description ? { description: row.description } : {}),
          schema: safeJsonParse<Record<string, unknown>>(row.schema_json, {
            type: 'object',
            properties: {},
          }),
          ...(row.source_json ? { source: safeJsonParse(row.source_json, undefined) } : {}),
          updatedAt: row.updated_at,
        },
      };
    },

    getSchemaByName(collectionId: string, name: string): ApiDataModel | null {
      const row = db
        .prepare(
          `SELECT id, collection_id, name, folder_path, description, schema_json, source_json, updated_at
           FROM schemas
           WHERE collection_id = ? AND name = ?`,
        )
        .get(collectionId, name) as
        | {
            id: string;
            collection_id: string;
            name: string;
            folder_path: string;
            description: string;
            schema_json: string;
            source_json: string | null;
            updated_at: string;
          }
        | undefined;
      if (!row) return null;
      return {
        id: row.id,
        collectionId: row.collection_id,
        name: row.name,
        ...(row.folder_path ? { folderPath: row.folder_path } : {}),
        ...(row.description ? { description: row.description } : {}),
        schema: safeJsonParse<Record<string, unknown>>(row.schema_json, {
          type: 'object',
          properties: {},
        }),
        ...(row.source_json ? { source: safeJsonParse(row.source_json, undefined) } : {}),
        updatedAt: row.updated_at,
      };
    },

    getSchemaMapForCollection(collectionId: string): Record<string, Record<string, unknown>> {
      const rows = db
        .prepare(
          'SELECT name, schema_json FROM schemas WHERE collection_id = ? ORDER BY sort_order ASC, name ASC',
        )
        .all(collectionId) as Array<{ name: string; schema_json: string }>;
      const map: Record<string, Record<string, unknown>> = Object.create(null) as Record<
        string,
        Record<string, unknown>
      >;
      for (const r of rows) {
        const parsed = safeJsonParse<Record<string, unknown> | null>(r.schema_json, null);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.defineProperty(map, r.name, {
            value: parsed,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
      }
      return map;
    },

    upsertSchema(collectionId: string, model: ApiDataModel) {
      const cleanName = model.name.trim();
      if (!cleanName) {
        throw new Error('Data model name cannot be empty.');
      }
      return runInTransaction(() => {
        const existingById = db
          .prepare('SELECT collection_id, name, sort_order FROM schemas WHERE id = ?')
          .get(model.id) as
          { collection_id?: string; name?: string; sort_order?: number } | undefined;
        if (existingById?.collection_id && existingById.collection_id !== collectionId) {
          throw new Error(
            `Data model "${model.id}" already belongs to collection "${existingById.collection_id}".`,
          );
        }
        const conflictByName = db
          .prepare('SELECT id FROM schemas WHERE collection_id = ? AND name = ? AND id != ?')
          .get(collectionId, cleanName, model.id) as { id?: string } | undefined;
        if (conflictByName?.id) {
          throw new Error(`A data model named "${cleanName}" already exists in this collection.`);
        }

        const renamedFrom =
          existingById?.name && existingById.name !== cleanName ? existingById.name : undefined;
        const sortOrder =
          existingById?.sort_order !== undefined
            ? existingById.sort_order
            : Number(
                (
                  db
                    .prepare(
                      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM schemas WHERE collection_id = ?',
                    )
                    .get(collectionId) as { next_order?: number } | undefined
                )?.next_order ?? 0,
              );

        const updatedAt = model.updatedAt || new Date().toISOString();
        const rootType = inferSchemaRootType(model.schema);
        const selfRewritten = renamedFrom
          ? rewriteSchemaRefs(model.schema, renamedFrom, cleanName).value
          : model.schema;

        db.prepare(
          `INSERT INTO schemas (
            id, collection_id, name, folder_path, description, root_type, schema_json, source_json, sort_order, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            folder_path = excluded.folder_path,
            description = excluded.description,
            root_type = excluded.root_type,
            schema_json = excluded.schema_json,
            source_json = excluded.source_json,
            sort_order = excluded.sort_order,
            updated_at = excluded.updated_at`,
        ).run(
          model.id,
          collectionId,
          cleanName,
          model.folderPath ?? '',
          model.description ?? '',
          rootType,
          JSON.stringify(selfRewritten ?? {}),
          model.source ? JSON.stringify(model.source) : null,
          sortOrder,
          updatedAt,
        );

        db.prepare('DELETE FROM schemas_fts WHERE schema_id = ?').run(model.id);
        db.prepare(
          `INSERT INTO schemas_fts (schema_id, collection_id, name, folder_path, description)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(model.id, collectionId, cleanName, model.folderPath ?? '', model.description ?? '');

        let rewrittenEndpoints = 0;
        let rewrittenSchemas = 0;
        if (renamedFrom) {
          // Cascade-update $ref pointers in sibling schemas and endpoints within this collection
          const otherSchemas = db
            .prepare('SELECT id, schema_json FROM schemas WHERE collection_id = ? AND id != ?')
            .all(collectionId, model.id) as Array<{ id: string; schema_json: string }>;
          const updateSchemaJson = db.prepare(
            'UPDATE schemas SET schema_json = ?, updated_at = ? WHERE id = ?',
          );
          for (const row of otherSchemas) {
            const parsed = safeJsonParse<Record<string, unknown> | null>(row.schema_json, null);
            if (!parsed) continue;
            const res = rewriteSchemaRefs(parsed, renamedFrom, cleanName);
            if (res.changed) {
              updateSchemaJson.run(JSON.stringify(res.value), updatedAt, row.id);
              rewrittenSchemas += 1;
            }
          }

          const colEndpoints = db
            .prepare('SELECT id, definition_json FROM endpoints WHERE collection_id = ?')
            .all(collectionId) as Array<{ id: string; definition_json: string }>;
          const updateEpJson = db.prepare(
            'UPDATE endpoints SET definition_json = ?, updated_at = ? WHERE id = ?',
          );
          for (const row of colEndpoints) {
            const parsed = safeJsonParse<ApiEndpoint | null>(row.definition_json, null);
            if (!parsed) continue;
            const res = rewriteSchemaRefs(parsed, renamedFrom, cleanName);
            if (res.changed) {
              updateEpJson.run(JSON.stringify(res.value), updatedAt, row.id);
              rewrittenEndpoints += 1;
            }
          }
        }

        db.prepare('UPDATE collections SET updated_at = ? WHERE id = ?').run(
          updatedAt,
          collectionId,
        );
        return { ...(renamedFrom ? { renamedFrom } : {}), rewrittenEndpoints, rewrittenSchemas };
      });
    },

    deleteSchema(collectionId: string, schemaId: string): boolean {
      return runInTransaction(() => {
        const res = db
          .prepare('DELETE FROM schemas WHERE id = ? AND collection_id = ?')
          .run(schemaId, collectionId);
        if (Number(res.changes ?? 0) > 0) {
          db.prepare('DELETE FROM schemas_fts WHERE schema_id = ?').run(schemaId);
          db.prepare('UPDATE collections SET updated_at = ? WHERE id = ?').run(
            new Date().toISOString(),
            collectionId,
          );
          return true;
        }
        return false;
      });
    },

    getSchemaUsages(collectionId: string, schemaName: string): SchemaUsageRef[] {
      const epRows = db
        .prepare(
          'SELECT definition_json FROM endpoints WHERE collection_id = ? ORDER BY sort_order ASC',
        )
        .all(collectionId) as Array<{ definition_json: string }>;
      const endpoints = epRows
        .map((r) => safeJsonParse<ApiEndpoint | null>(r.definition_json, null))
        .filter((e): e is ApiEndpoint => e !== null);

      const sRows = db
        .prepare(
          'SELECT id, collection_id, name, folder_path, description, schema_json, updated_at FROM schemas WHERE collection_id = ?',
        )
        .all(collectionId) as Array<{
        id: string;
        collection_id: string;
        name: string;
        folder_path: string;
        description: string;
        schema_json: string;
        updated_at: string;
      }>;
      const models: ApiDataModel[] = sRows.map((r) => ({
        id: r.id,
        collectionId: r.collection_id,
        name: r.name,
        ...(r.folder_path ? { folderPath: r.folder_path } : {}),
        ...(r.description ? { description: r.description } : {}),
        schema: safeJsonParse<Record<string, unknown>>(r.schema_json, {}),
        updatedAt: r.updated_at,
      }));
      return findSchemaUsages(schemaName, endpoints, models);
    },

    searchSchemasFts(options): FtsSchemaSearchHit[] {
      const limit = Math.max(1, Math.min(options.limit ?? 40, 200));
      const query = (options.query ?? '').trim();
      const ftsQuery = query ? buildSafeFtsQuery(query) : null;
      if (ftsQuery) {
        const whereCol = options.collectionId ? 'AND f.collection_id = ?' : '';
        const params: Array<string | number> = [ftsQuery];
        if (options.collectionId) params.push(options.collectionId);
        params.push(limit);
        const rows = db
          .prepare(
            `SELECT s.id AS schema_id, s.collection_id, c.name AS collection_name,
                    s.name, s.folder_path, s.root_type, s.description
             FROM schemas_fts f
             JOIN schemas s ON s.id = f.schema_id AND s.collection_id = f.collection_id
             JOIN collections c ON c.id = s.collection_id
             WHERE schemas_fts MATCH ? ${whereCol}
             ORDER BY bm25(schemas_fts), s.name ASC
             LIMIT ?`,
          )
          .all(...params) as Array<{
          schema_id: string;
          collection_id: string;
          collection_name: string;
          name: string;
          folder_path: string;
          root_type: string;
          description: string;
        }>;
        return rows.map((r) => ({
          schemaId: r.schema_id,
          collectionId: r.collection_id,
          collectionName: r.collection_name,
          name: r.name,
          ...(r.folder_path ? { folderPath: r.folder_path } : {}),
          rootType: r.root_type || 'object',
          ...(r.description ? { description: r.description.slice(0, 160) } : {}),
        }));
      }

      const conditions: string[] = [];
      const params: Array<string | number> = [];
      if (options.collectionId) {
        conditions.push('s.collection_id = ?');
        params.push(options.collectionId);
      }
      if (query) {
        const escapedQuery = query.toLowerCase().replace(/[\\%_]/g, '\\$&');
        const pattern = `%${escapedQuery}%`;
        conditions.push(
          "(LOWER(s.name) LIKE ? ESCAPE '\\' OR LOWER(s.folder_path) LIKE ? ESCAPE '\\' OR LOWER(s.description) LIKE ? ESCAPE '\\')",
        );
        params.push(pattern, pattern, pattern);
      }
      params.push(limit);
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT s.id AS schema_id, s.collection_id, c.name AS collection_name,
                  s.name, s.folder_path, s.root_type, s.description
           FROM schemas s
           JOIN collections c ON c.id = s.collection_id
           ${whereClause}
           ORDER BY s.sort_order ASC, s.name ASC
           LIMIT ?`,
        )
        .all(...params) as Array<{
        schema_id: string;
        collection_id: string;
        collection_name: string;
        name: string;
        folder_path: string;
        root_type: string;
        description: string;
      }>;
      return rows.map((r) => ({
        schemaId: r.schema_id,
        collectionId: r.collection_id,
        collectionName: r.collection_name,
        name: r.name,
        ...(r.folder_path ? { folderPath: r.folder_path } : {}),
        rootType: r.root_type || 'object',
        ...(r.description ? { description: r.description.slice(0, 160) } : {}),
      }));
    },

    listEnvironments(): ApiEnvironment[] {
      const rows = db
        .prepare('SELECT data_json FROM environments ORDER BY sort_order ASC')
        .all() as Array<{ data_json: string }>;
      return rows
        .map((r) => safeJsonParse<ApiEnvironment | null>(r.data_json, null))
        .filter((env): env is ApiEnvironment => env !== null);
    },

    replaceEnvironments(environments: readonly ApiEnvironment[]): void {
      runInTransaction(() => {
        db.prepare('DELETE FROM environments').run();
        const insert = db.prepare(
          'INSERT INTO environments (id, name, sort_order, data_json, updated_at) VALUES (?, ?, ?, ?, ?)',
        );
        environments.forEach((env, idx) => {
          insert.run(
            env.id,
            env.name,
            idx,
            JSON.stringify(env),
            env.updatedAt || new Date().toISOString(),
          );
        });
      });
    },

    getMeta<T>(key: string): T | null {
      const row = db.prepare('SELECT value_json FROM kv_meta WHERE key = ?').get(key) as
        { value_json?: string } | undefined;
      return row ? safeJsonParse<T | null>(row.value_json, null) : null;
    },

    setMeta(key: string, value: unknown): void {
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO kv_meta (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      ).run(key, JSON.stringify(value ?? null), now);
    },

    listHistory(limit = MAX_HISTORY_ENTRIES): HistoryEntry[] {
      const rows = db
        .prepare(
          'SELECT entry_json FROM request_history ORDER BY created_at DESC, rowid DESC LIMIT ?',
        )
        .all(Math.max(1, Math.min(200, limit))) as Array<{ entry_json: string }>;
      return rows
        .map((r) => safeJsonParse<HistoryEntry | null>(r.entry_json, null))
        .filter((h): h is HistoryEntry => h !== null);
    },

    appendHistory(entry: HistoryEntry): void {
      runInTransaction(() => {
        db.prepare(
          `INSERT OR REPLACE INTO request_history (id, endpoint_id, method, url, status, duration_ms, entry_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          entry.id,
          entry.endpointId ?? null,
          entry.method,
          entry.url,
          entry.status ?? null,
          entry.durationMs ?? null,
          JSON.stringify(entry),
          entry.timestamp || new Date().toISOString(),
        );
        db.prepare(
          `DELETE FROM request_history WHERE id NOT IN (
             SELECT id FROM request_history ORDER BY created_at DESC, rowid DESC LIMIT ?
           )`,
        ).run(MAX_HISTORY_ENTRIES);
      });
    },

    replaceHistory(entries: readonly HistoryEntry[]): void {
      runInTransaction(() => {
        db.prepare('DELETE FROM request_history').run();
        const insert = db.prepare(
          `INSERT OR REPLACE INTO request_history (id, endpoint_id, method, url, status, duration_ms, entry_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const entry of entries.slice(0, MAX_HISTORY_ENTRIES)) {
          insert.run(
            entry.id,
            entry.endpointId ?? null,
            entry.method,
            entry.url,
            entry.status ?? null,
            entry.durationMs ?? null,
            JSON.stringify(entry),
            entry.timestamp || new Date().toISOString(),
          );
        }
      });
    },

    clearHistory(): void {
      db.prepare('DELETE FROM request_history').run();
    },

    replaceAllState(input): void {
      runInTransaction(() => {
        db.prepare('DELETE FROM endpoints_fts').run();
        db.prepare('DELETE FROM endpoints').run();
        db.prepare('DELETE FROM schemas_fts').run();
        db.prepare('DELETE FROM schemas').run();
        db.prepare('DELETE FROM folders').run();
        db.prepare('DELETE FROM collections').run();
        input.collections.forEach((col, idx) => {
          upsertCollectionInternal(col, idx);
        });

        db.prepare('DELETE FROM environments').run();
        const insertEnv = db.prepare(
          'INSERT INTO environments (id, name, sort_order, data_json, updated_at) VALUES (?, ?, ?, ?, ?)',
        );
        input.environments.forEach((env, idx) => {
          insertEnv.run(
            env.id,
            env.name,
            idx,
            JSON.stringify(env),
            env.updatedAt || new Date().toISOString(),
          );
        });

        const now = new Date().toISOString();
        const putMeta = db.prepare(
          `INSERT INTO kv_meta (key, value_json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        );
        putMeta.run('activeEnvironmentId', JSON.stringify(input.activeEnvironmentId ?? null), now);
        if (input.activeCollectionId !== undefined) {
          putMeta.run('activeCollectionId', JSON.stringify(input.activeCollectionId ?? null), now);
        }
        if (input.apifoxConfig !== undefined) {
          putMeta.run('apifoxConfig', JSON.stringify(input.apifoxConfig), now);
        }
        if (input.cookieJar !== undefined) {
          putMeta.run('cookieJar', JSON.stringify(input.cookieJar), now);
        }
        if (input.history !== undefined) {
          db.prepare('DELETE FROM request_history').run();
          const insertHist = db.prepare(
            `INSERT OR REPLACE INTO request_history (id, endpoint_id, method, url, status, duration_ms, entry_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          );
          for (const entry of input.history.slice(0, MAX_HISTORY_ENTRIES)) {
            insertHist.run(
              entry.id,
              entry.endpointId ?? null,
              entry.method,
              entry.url,
              entry.status ?? null,
              entry.durationMs ?? null,
              JSON.stringify(entry),
              entry.timestamp || now,
            );
          }
        }
      });
    },

    close(): void {
      if (closed) return;
      closed = true;
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        /* Ignore checkpoint failure during shutdown. */
      }
      db.close();
    },
  };
}

export { toEndpointIndexItem };
