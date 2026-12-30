/**
 * @file API Studio SQLite 集合事务写入与变更子模块。
 * @implementation 实现 collections / folders / endpoints / schemas 的全量写入、目录替换、元数据补丁与级联删除。
 * @updated 2026-12-29T23:26:00-08:00
 */
import { inferSchemaRootType } from '../../../../shared/data-models.js';
import type { ApiCollection, ApiFolder } from '../../../../shared/types.js';
import { extractEndpointTags, safeJsonParse } from '../query-codec.js';
import type { ApiStudioDb, SqliteContext } from '../types.js';

export type CollectionMutations = Pick<
  ApiStudioDb,
  'upsertCollection' | 'replaceCollectionFolders' | 'updateCollectionMeta' | 'deleteCollection'
> & {
  upsertCollectionInternal(collection: ApiCollection, sortOrder?: number): void;
};

export function createCollectionMutations(ctx: SqliteContext): CollectionMutations {
  const { db, runInTransaction } = ctx;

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
    upsertCollectionInternal,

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
  };
}
