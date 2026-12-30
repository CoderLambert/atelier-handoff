/**
 * @file API Studio SQLite 单接口 CRUD 与 FTS5 全文检索子模块。
 * @implementation 实现按需单接口读取、事务级写入/删除及带 LIKE 回退的 BM25 全文检索。
 * @updated 2026-12-29T23:26:00-08:00
 */
import type { ApiEndpoint } from '../../../../shared/types.js';
import { buildSafeFtsQuery, extractEndpointTags, safeJsonParse } from '../query-codec.js';
import type { ApiStudioDb, FtsEndpointSearchHit, SqliteContext } from '../types.js';
import { mapFtsEndpointSearchRow, type EndpointSearchRow } from './row-mappers.js';

export type EndpointOps = Pick<
  ApiStudioDb,
  'getEndpoint' | 'upsertEndpoint' | 'deleteEndpoint' | 'searchEndpointsFts'
>;

export function createEndpointOps(ctx: SqliteContext): EndpointOps {
  const { db, runInTransaction } = ctx;

  return {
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
          .all(...params) as EndpointSearchRow[];

        if (rows.length > 0) {
          return rows.map(mapFtsEndpointSearchRow);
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
        .all(...params) as EndpointSearchRow[];
      return rows.map(mapFtsEndpointSearchRow);
    },
  };
}
