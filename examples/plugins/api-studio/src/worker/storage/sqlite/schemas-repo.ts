/**
 * @file 实现 API Studio SQLite 数据模型（Schema）的 CRUD、引用重写与 FTS5 检索仓储。
 * @implementation 管理 schemas 与 schemas_fts 表，支持模型重命名时事务级联重写集合内端点与模型的 $ref 引用。
 * @updated 2026-12-26T19:45:00-08:00
 */
import {
  findSchemaUsages,
  inferSchemaRootType,
  rewriteSchemaRefs,
} from '../../../shared/data-models.js';
import type {
  ApiDataModel,
  ApiEndpoint,
  DataModelIndexItem,
  SchemaUsageRef,
} from '../../../shared/types.js';
import { buildSafeFtsQuery, safeJsonParse } from './query-codec.js';
import type { ApiStudioDb, FtsSchemaSearchHit, SqliteContext } from './types.js';

export type SchemasRepo = Pick<
  ApiStudioDb,
  | 'listSchemas'
  | 'getSchema'
  | 'getSchemaByName'
  | 'getSchemaMapForCollection'
  | 'upsertSchema'
  | 'deleteSchema'
  | 'getSchemaUsages'
  | 'searchSchemasFts'
>;

export function createSchemasRepo(ctx: SqliteContext): SchemasRepo {
  const { db, runInTransaction } = ctx;

  return {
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
          | { collection_id?: string; name?: string; sort_order?: number }
          | undefined;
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
        const whereCol = options.collectionId ? 'AND schemas_fts.collection_id = ?' : '';
        const params: Array<string | number> = [ftsQuery];
        if (options.collectionId) params.push(options.collectionId);
        params.push(limit);
        const rows = db
          .prepare(
            `SELECT s.id AS schema_id, s.collection_id, c.name AS collection_name,
                    s.name, s.folder_path, s.root_type, s.description
             FROM schemas_fts
             JOIN schemas s ON s.id = schemas_fts.schema_id AND s.collection_id = schemas_fts.collection_id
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
  };
}
