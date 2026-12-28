/**
 * @file 实现 API Studio SQLite 集合、目录与接口的 CRUD 及 FTS5 检索仓储。
 * @implementation 封装 collections / folders / endpoints / endpoints_fts 的事务写入、摘要聚合、按需单接口读取与 BM25 全文检索。
 * @updated 2026-12-26T19:45:00-08:00
 */
import { inferSchemaRootType } from '../../../shared/data-models.js';
import type {
  ApiCollection,
  ApiDataModel,
  ApiEndpoint,
  ApiFolder,
  CollectionIndexPayload,
  CollectionSummary,
  DataModelIndexItem,
  EndpointIndexItem,
  HttpMethod,
} from '../../../shared/types.js';
import { buildSafeFtsQuery, extractEndpointTags, safeJsonParse } from './query-codec.js';
import type { ApiStudioDb, FtsEndpointSearchHit, SqliteContext } from './types.js';

export type CollectionsRepo = Pick<
  ApiStudioDb,
  | 'listCollectionSummaries'
  | 'getCollectionIndex'
  | 'getFullCollection'
  | 'loadAllFullCollections'
  | 'upsertCollection'
  | 'replaceCollectionFolders'
  | 'updateCollectionMeta'
  | 'deleteCollection'
  | 'getEndpoint'
  | 'upsertEndpoint'
  | 'deleteEndpoint'
  | 'searchEndpointsFts'
> & {
  upsertCollectionInternal(collection: ApiCollection, sortOrder?: number): void;
};

export function createCollectionsRepo(ctx: SqliteContext): CollectionsRepo {
  const { db, runInTransaction } = ctx;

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
            | { cnt?: number }
            | undefined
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

  const repo: CollectionsRepo = {
    upsertCollectionInternal,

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
        const col = repo.getFullCollection(row.id);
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
        | { collection_id: string; collection_name: string; definition_json: string }
        | undefined;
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
  };

  return repo;
}
