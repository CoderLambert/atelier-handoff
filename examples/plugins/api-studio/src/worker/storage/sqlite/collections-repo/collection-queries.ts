/**
 * @file API Studio SQLite 集合只读查询子模块。
 * @implementation 实现集合摘要列表、集合索引载荷、完整集合读取及全量集合加载。
 * @updated 2026-12-29T23:26:00-08:00
 */
import type {
  ApiCollection,
  ApiEndpoint,
  CollectionIndexPayload,
  CollectionSummary,
} from '../../../../shared/types.js';
import { safeJsonParse } from '../query-codec.js';
import type { ApiStudioDb, SqliteContext } from '../types.js';
import {
  buildCollectionSummaryFromRow,
  mapEndpointIndexRow,
  mapFullSchemaRow,
  mapSchemaIndexRow,
  type CollectionRow,
  type EndpointIndexRow,
  type FullSchemaRow,
  type SchemaIndexRow,
} from './row-mappers.js';

export type CollectionQueries = Pick<
  ApiStudioDb,
  'listCollectionSummaries' | 'getCollectionIndex' | 'getFullCollection' | 'loadAllFullCollections'
>;

export function createCollectionQueries(ctx: SqliteContext): CollectionQueries {
  const { db } = ctx;

  const queries: CollectionQueries = {
    listCollectionSummaries(): CollectionSummary[] {
      const rows = db
        .prepare(
          `SELECT c.id, c.name, c.version, c.description, c.meta_json, c.updated_at,
                  (SELECT COUNT(*) FROM endpoints e WHERE e.collection_id = c.id) AS endpoint_count
           FROM collections c
           ORDER BY c.sort_order ASC, c.updated_at DESC`,
        )
        .all() as Array<CollectionRow & { endpoint_count: number }>;
      return rows.map((row) => buildCollectionSummaryFromRow(db, row));
    },

    getCollectionIndex(collectionId: string): CollectionIndexPayload | null {
      const row = db
        .prepare(
          `SELECT c.id, c.name, c.version, c.description, c.meta_json, c.updated_at,
                  (SELECT COUNT(*) FROM endpoints e WHERE e.collection_id = c.id) AS endpoint_count
           FROM collections c WHERE c.id = ?`,
        )
        .get(collectionId) as (CollectionRow & { endpoint_count: number }) | undefined;
      if (!row) return null;

      const summary = buildCollectionSummaryFromRow(db, row);
      const epRows = db
        .prepare(
          `SELECT id, folder_id, name, method, url, description, tags_json, cases_summary_json,
                  has_response_schema, updated_at
           FROM endpoints
           WHERE collection_id = ?
           ORDER BY sort_order ASC`,
        )
        .all(collectionId) as EndpointIndexRow[];

      const schemaRows = db
        .prepare(
          `SELECT id, collection_id, name, folder_path, description, root_type, updated_at
           FROM schemas
           WHERE collection_id = ?
           ORDER BY sort_order ASC, name ASC`,
        )
        .all(collectionId) as SchemaIndexRow[];

      return {
        collection: summary,
        endpoints: epRows.map(mapEndpointIndexRow),
        schemas: schemaRows.map(mapSchemaIndexRow),
      };
    },

    getFullCollection(collectionId: string): ApiCollection | null {
      const row = db
        .prepare(
          'SELECT id, name, version, description, meta_json, updated_at FROM collections WHERE id = ?',
        )
        .get(collectionId) as CollectionRow | undefined;
      if (!row) return null;

      const summary = buildCollectionSummaryFromRow(db, row);
      const epRows = db
        .prepare(
          'SELECT definition_json FROM endpoints WHERE collection_id = ? ORDER BY sort_order ASC',
        )
        .all(collectionId) as Array<{ definition_json: string }>;
      const endpoints = epRows
        .map((r) => safeJsonParse<ApiEndpoint | null>(r.definition_json, null))
        .filter((ep): ep is ApiEndpoint => ep !== null);

      const sRows = db
        .prepare(
          `SELECT id, collection_id, name, folder_path, description, schema_json, source_json, updated_at
           FROM schemas
           WHERE collection_id = ?
           ORDER BY sort_order ASC, name ASC`,
        )
        .all(collectionId) as FullSchemaRow[];
      const loadedSchemas = sRows.map(mapFullSchemaRow);

      return {
        id: summary.id,
        name: summary.name,
        ...(summary.version ? { version: summary.version } : {}),
        ...(summary.description ? { description: summary.description } : {}),
        ...(summary.servers ? { servers: summary.servers } : {}),
        ...(summary.defaults ? { defaults: summary.defaults } : {}),
        folders: summary.folders,
        endpoints,
        ...(loadedSchemas.length > 0 ? { schemas: loadedSchemas } : {}),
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
        const col = queries.getFullCollection(row.id);
        if (col) results.push(col);
      }
      return results;
    },
  };

  return queries;
}
