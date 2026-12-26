/**
 * @file examples/plugins/api-studio/src/worker/handlers/schemas.ts
 * @implementation 处理数据模型 Schema 列表、查询、映射、增删改与引用分析 Worker RPC。
 * @updated 2026-12-26T10:15:00-06:00
 */

import { findSchemaUsages, inferSchemaRootType } from '../../shared/data-models.js';
import { type ApiDataModel } from '../../shared/types.js';
import { mockServer, workerState } from '../runtime-state.js';

export async function handleSchemasRpc(
  method: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
    case 'schemas.list': {
      const collectionId = String(
        input.collectionId ?? workerState.activeCollectionId ?? '',
      ).trim();
      if (!collectionId) return { schemas: [] };
      if (workerState.studioDb) {
        return { schemas: workerState.studioDb.listSchemas(collectionId) };
      }
      const col = workerState.collections.find((c) => c.id === collectionId);
      return {
        schemas: (col?.schemas ?? []).map((s) => ({
          id: s.id,
          collectionId: s.collectionId,
          name: s.name,
          ...(s.folderPath ? { folderPath: s.folderPath } : {}),
          ...(s.description ? { description: s.description.slice(0, 160) } : {}),
          rootType: inferSchemaRootType(s.schema),
          updatedAt: s.updatedAt,
        })),
      };
    }

    case 'schemas.get': {
      const schemaId = String(input.schemaId ?? '').trim();
      if (!schemaId) throw new Error('schemaId is required.');
      if (workerState.studioDb) {
        const found = workerState.studioDb.getSchema(schemaId);
        if (!found) throw new Error(`Data model "${schemaId}" not found.`);
        return found;
      }
      for (const col of workerState.collections) {
        const found = (col.schemas ?? []).find((s) => s.id === schemaId);
        if (found) {
          return { collectionId: col.id, collectionName: col.name, schema: found };
        }
      }
      throw new Error(`Data model "${schemaId}" not found.`);
    }

    case 'schemas.getMap': {
      const collectionId = String(
        input.collectionId ?? workerState.activeCollectionId ?? '',
      ).trim();
      if (!collectionId) return { schemas: {} };
      if (workerState.studioDb) {
        return { schemas: workerState.studioDb.getSchemaMapForCollection(collectionId) };
      }
      const col = workerState.collections.find((c) => c.id === collectionId);
      const map = Object.create(null) as Record<string, Record<string, unknown>>;
      for (const s of col?.schemas ?? []) {
        Object.defineProperty(map, s.name, {
          value: s.schema,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return { schemas: map };
    }

    case 'schemas.upsert': {
      const collectionId = String(input.collectionId ?? '').trim();
      const model = input.schema as ApiDataModel | undefined;
      if (!collectionId || !model || typeof model !== 'object') {
        throw new Error('collectionId and schema are required.');
      }
      if (!workerState.studioDb)
        throw new Error('SQLite storage is required to persist data models.');
      const res = workerState.studioDb.upsertSchema(collectionId, {
        ...model,
        collectionId,
        updatedAt: model.updatedAt || new Date().toISOString(),
      });
      const refreshedCol = workerState.studioDb.getFullCollection(collectionId);
      if (refreshedCol) {
        const idx = workerState.collections.findIndex((c) => c.id === collectionId);
        if (idx >= 0) workerState.collections[idx] = refreshedCol;
      }
      if (mockServer.getState().running)
        mockServer.updateRoutes(workerState.studioDb.loadAllFullCollections());
      return {
        ok: true,
        ...res,
        index: workerState.studioDb.getCollectionIndex(collectionId),
        schemaMap: workerState.studioDb.getSchemaMapForCollection(collectionId),
      };
    }

    case 'schemas.delete': {
      const collectionId = String(input.collectionId ?? '').trim();
      const schemaId = String(input.schemaId ?? '').trim();
      if (!collectionId || !schemaId) {
        throw new Error('collectionId and schemaId are required.');
      }
      if (!workerState.studioDb)
        throw new Error('SQLite storage is required to delete data models.');
      const deleted = workerState.studioDb.deleteSchema(collectionId, schemaId);
      const refreshedCol = workerState.studioDb.getFullCollection(collectionId);
      if (refreshedCol) {
        const idx = workerState.collections.findIndex((c) => c.id === collectionId);
        if (idx >= 0) workerState.collections[idx] = refreshedCol;
      }
      if (mockServer.getState().running)
        mockServer.updateRoutes(workerState.studioDb.loadAllFullCollections());
      return {
        ok: deleted,
        index: workerState.studioDb.getCollectionIndex(collectionId),
        schemaMap: workerState.studioDb.getSchemaMapForCollection(collectionId),
      };
    }

    case 'schemas.usages': {
      const collectionId = String(
        input.collectionId ?? workerState.activeCollectionId ?? '',
      ).trim();
      const name = String(input.name ?? '').trim();
      if (!collectionId || !name) return { usages: [] };
      if (workerState.studioDb)
        return { usages: workerState.studioDb.getSchemaUsages(collectionId, name) };
      const col = workerState.collections.find((c) => c.id === collectionId);
      if (!col) return { usages: [] };
      return { usages: findSchemaUsages(name, col.endpoints, col.schemas ?? []) };
    }

    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}
