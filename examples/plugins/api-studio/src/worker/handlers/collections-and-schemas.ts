/**
 * @file examples/plugins/api-studio/src/worker/handlers/collections-and-schemas.ts
 * @implementation 处理集合、文件夹、端点、环境、历史记录、数据模型 Schema 以及 KV 迁移/分片同步相关 Worker RPC。
 * @updated 2026-12-26
 */

import { randomUUID } from 'node:crypto';
import { findSchemaUsages, inferSchemaRootType } from '../../shared/data-models.js';
import { sanitizeCookieJarEntries } from '../../shared/cookie-jar.js';
import {
  MAX_HISTORY_ENTRIES,
  type ApiCollection,
  type ApiDataModel,
  type ApiEndpoint,
  type ApiEnvironment,
  type ApiFolder,
  type ApifoxConfig,
  type CookieJarEntry,
  type HistoryEntry,
  type SharedRequestDefaults,
} from '../../shared/types.js';
import { toEndpointIndexItem } from '../storage/sqlite-store.js';
import {
  buildBootstrapPayload,
  buildSafeSnapshot,
  sanitizeScopeDefaultsForPersistence,
} from '../credentials.js';
import {
  MAX_PENDING_SYNC_BUFFERS,
  MAX_PENDING_SYNC_BYTES,
  buildCollectionSummaryFromMemory,
  findEndpointById,
  getCollectionIndexPayload,
  hydrateMemoryFromDb,
  listAllCollectionSummaries,
  mockServer,
  pendingSyncBuffers,
  persistMergedCollection,
  prunePendingSyncBuffers,
  pushHistory,
  workerState,
} from '../runtime-state.js';

export async function handleCollectionsAndSchemasRpc(
  method: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
    case 'collections.getIndex': {
      const collectionId = String(input.collectionId ?? '').trim();
      if (!collectionId) throw new Error('collectionId is required.');
      const payload = getCollectionIndexPayload(collectionId);
      if (!payload) throw new Error(`Collection "${collectionId}" not found.`);
      workerState.activeCollectionId = collectionId;
      workerState.studioDb?.setMeta('activeCollectionId', collectionId);
      return payload;
    }

    case 'collections.setActive': {
      const collectionId =
        typeof input.collectionId === 'string' && input.collectionId.trim()
          ? input.collectionId.trim()
          : null;
      workerState.activeCollectionId = collectionId;
      workerState.studioDb?.setMeta('activeCollectionId', collectionId);
      return { ok: true, activeCollectionId: workerState.activeCollectionId };
    }

    case 'collections.upsert': {
      const col = input.collection as ApiCollection | undefined;
      if (!col || !col.id || !col.name) throw new Error('Valid collection is required.');
      workerState.studioDb?.upsertCollection(col);
      workerState.studioDb?.setMeta('activeCollectionId', col.id);
      const idx = workerState.collections.findIndex((c) => c.id === col.id);
      if (idx >= 0) {
        workerState.collections[idx] = col;
      } else {
        workerState.collections.push(col);
      }
      workerState.activeCollectionId = col.id;
      if (mockServer.getState().running) mockServer.updateRoutes(workerState.collections);
      return {
        ok: true,
        collectionIndex: getCollectionIndexPayload(col.id),
        collections: listAllCollectionSummaries(),
      };
    }

    case 'collections.delete': {
      const collectionId = String(input.collectionId ?? '').trim();
      if (!collectionId) throw new Error('collectionId is required.');
      const nextCollections = workerState.collections.filter((c) => c.id !== collectionId);
      const nextActiveId =
        workerState.activeCollectionId === collectionId
          ? (nextCollections[0]?.id ?? null)
          : workerState.activeCollectionId;
      workerState.studioDb?.deleteCollection(collectionId);
      if (workerState.activeCollectionId === collectionId) {
        workerState.studioDb?.setMeta('activeCollectionId', nextActiveId);
      }
      workerState.collections = nextCollections;
      workerState.activeCollectionId = nextActiveId;
      if (mockServer.getState().running) mockServer.updateRoutes(workerState.collections);
      return {
        ok: true,
        activeCollectionId: workerState.activeCollectionId,
        collections: listAllCollectionSummaries(),
        activeCollectionIndex: workerState.activeCollectionId
          ? getCollectionIndexPayload(workerState.activeCollectionId)
          : null,
      };
    }

    case 'folders.upsert': {
      const collectionId = String(input.collectionId ?? '').trim();
      const folders = Array.isArray(input.folders) ? (input.folders as ApiFolder[]) : null;
      if (!collectionId || !folders) {
        throw new Error('collectionId and folders array are required.');
      }
      const col = workerState.collections.find((c) => c.id === collectionId);
      if (!col) throw new Error(`Collection "${collectionId}" not found.`);
      const safeFolders: ApiFolder[] = [];
      for (const f of folders) {
        if (f.defaults) {
          safeFolders.push({
            ...f,
            defaults: await sanitizeScopeDefaultsForPersistence('folder', f.id, f.defaults),
          });
        } else {
          safeFolders.push(f);
        }
      }
      workerState.studioDb?.replaceCollectionFolders(collectionId, safeFolders);
      col.folders = safeFolders;
      col.updatedAt = new Date().toISOString();
      return { ok: true, folders: col.folders };
    }

    case 'collections.updateMeta': {
      const collectionId = String(input.collectionId ?? '').trim();
      if (!collectionId) throw new Error('collectionId is required.');
      const col = workerState.collections.find((c) => c.id === collectionId);
      if (!col) throw new Error(`Collection "${collectionId}" not found.`);
      const patch: {
        name?: string;
        version?: string;
        description?: string;
        servers?: ApiCollection['servers'];
        defaults?: SharedRequestDefaults;
        wsSessions?: ApiCollection['wsSessions'];
        source?: ApiCollection['source'];
        updatedAt?: string;
      } = { updatedAt: new Date().toISOString() };
      if (typeof input.name === 'string' && input.name.trim()) {
        col.name = input.name.trim();
        patch.name = col.name;
      }
      if (typeof input.version === 'string') {
        col.version = input.version;
        patch.version = col.version;
      }
      if (typeof input.description === 'string') {
        col.description = input.description;
        patch.description = col.description;
      }
      if (Array.isArray(input.servers)) {
        col.servers = input.servers as ApiCollection['servers'];
        patch.servers = col.servers;
      }
      if ('defaults' in input) {
        col.defaults = await sanitizeScopeDefaultsForPersistence(
          'collection',
          collectionId,
          input.defaults as SharedRequestDefaults | undefined,
        );
        patch.defaults = col.defaults;
      }
      if (Array.isArray(input.wsSessions)) {
        col.wsSessions = input.wsSessions as ApiCollection['wsSessions'];
        patch.wsSessions = col.wsSessions;
      }
      if ('source' in input) {
        col.source = input.source as ApiCollection['source'];
        patch.source = col.source;
      }
      col.updatedAt = patch.updatedAt!;
      workerState.studioDb?.updateCollectionMeta(collectionId, patch);
      return {
        ok: true,
        collection: buildCollectionSummaryFromMemory(col),
      };
    }

    case 'endpoints.get': {
      const endpointId = String(input.endpointId ?? '').trim();
      if (!endpointId) throw new Error('endpointId is required.');
      if (workerState.studioDb) {
        const found = workerState.studioDb.getEndpoint(endpointId);
        if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
        return found;
      }
      const found = findEndpointById(endpointId);
      if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
      return {
        collectionId: found.collection.id,
        collectionName: found.collection.name,
        endpoint: found.endpoint,
      };
    }

    case 'endpoints.upsert': {
      const collectionId = String(input.collectionId ?? '').trim();
      const endpoint = input.endpoint as ApiEndpoint | undefined;
      if (!collectionId || !endpoint || !endpoint.id) {
        throw new Error('collectionId and valid endpoint are required.');
      }
      const col = workerState.collections.find((c) => c.id === collectionId);
      if (!col) throw new Error(`Collection "${collectionId}" not found.`);
      workerState.studioDb?.upsertEndpoint(collectionId, endpoint);
      const epIdx = col.endpoints.findIndex((e) => e.id === endpoint.id);
      if (epIdx >= 0) {
        col.endpoints[epIdx] = endpoint;
      } else {
        col.endpoints.push(endpoint);
      }
      col.updatedAt = endpoint.updatedAt || new Date().toISOString();
      if (mockServer.getState().running) mockServer.updateRoutes(workerState.collections);
      return {
        ok: true,
        indexItem: toEndpointIndexItem(endpoint),
      };
    }

    case 'endpoints.delete': {
      const collectionId = String(input.collectionId ?? '').trim();
      const endpointId = String(input.endpointId ?? '').trim();
      if (!collectionId || !endpointId) {
        throw new Error('collectionId and endpointId are required.');
      }
      workerState.studioDb?.deleteEndpoint(collectionId, endpointId);
      const col = workerState.collections.find((c) => c.id === collectionId);
      if (col) {
        col.endpoints = col.endpoints.filter((e) => e.id !== endpointId);
      }
      if (mockServer.getState().running) mockServer.updateRoutes(workerState.collections);
      return { ok: true };
    }

    case 'environments.save': {
      if (Array.isArray(input.environments)) {
        workerState.environments = input.environments as ApiEnvironment[];
      }
      if ('activeEnvironmentId' in input) {
        workerState.activeEnvId =
          typeof input.activeEnvironmentId === 'string' ? input.activeEnvironmentId : null;
      }
      workerState.studioDb?.replaceEnvironments(workerState.environments);
      workerState.studioDb?.setMeta('activeEnvironmentId', workerState.activeEnvId);
      return { ok: true };
    }

    case 'history.append': {
      const entry = input.entry as HistoryEntry | undefined;
      if (!entry || !entry.id) throw new Error('Valid history entry is required.');
      workerState.history = [entry, ...workerState.history.filter((h) => h.id !== entry.id)].slice(
        0,
        MAX_HISTORY_ENTRIES,
      );
      workerState.studioDb?.appendHistory(entry);
      return { ok: true };
    }

    case 'history.clear': {
      workerState.history = [];
      workerState.studioDb?.clearHistory();
      return { ok: true };
    }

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

    case 'state.migrateFromKv': {
      let payload: Record<string, unknown> = input;
      const syncId = typeof input.syncId === 'string' ? input.syncId.trim() : '';
      if (syncId) {
        const buf = pendingSyncBuffers.get(syncId);
        pendingSyncBuffers.delete(syncId);
        if (!buf || buf.received !== buf.total) {
          throw new Error('Incomplete chunked state.migrateFromKv payload.');
        }
        payload = JSON.parse(buf.chunks.join('')) as Record<string, unknown>;
      }
      const nextCollections = Array.isArray(payload.collections)
        ? (payload.collections as ApiCollection[])
        : workerState.collections;
      const nextEnvironments = Array.isArray(payload.environments)
        ? (payload.environments as ApiEnvironment[]).map((env) => ({
            ...env,
            variables: (env.variables ?? []).map((v) => ({
              ...v,
              value: v.secret ? '' : v.value,
            })),
          }))
        : workerState.environments;
      const nextActiveEnvId =
        'activeEnvironmentId' in payload
          ? typeof payload.activeEnvironmentId === 'string'
            ? payload.activeEnvironmentId
            : null
          : workerState.activeEnvId;
      const nextActiveCollectionId =
        'activeCollectionId' in payload
          ? typeof payload.activeCollectionId === 'string'
            ? payload.activeCollectionId
            : null
          : workerState.activeCollectionId;
      const nextCookies = Array.isArray(payload.cookies)
        ? sanitizeCookieJarEntries(payload.cookies as CookieJarEntry[])
        : workerState.cookies;
      const nextHistory = Array.isArray(payload.history)
        ? (payload.history as HistoryEntry[]).slice(0, MAX_HISTORY_ENTRIES)
        : workerState.history;
      const nextApifoxConfig =
        payload.apifoxConfig && typeof payload.apifoxConfig === 'object'
          ? { ...workerState.apifoxConfig, ...(payload.apifoxConfig as Partial<ApifoxConfig>) }
          : workerState.apifoxConfig;
      if (workerState.studioDb) {
        workerState.studioDb.replaceAllState({
          collections: nextCollections,
          environments: nextEnvironments,
          activeEnvironmentId: nextActiveEnvId,
          activeCollectionId: nextActiveCollectionId,
          apifoxConfig: nextApifoxConfig,
          cookieJar: nextCookies,
          history: nextHistory,
        });
        workerState.studioDb.markMigratedFromKv();
      }
      workerState.collections = nextCollections;
      workerState.environments = nextEnvironments;
      workerState.activeEnvId = nextActiveEnvId;
      workerState.activeCollectionId = nextActiveCollectionId;
      workerState.cookies = nextCookies;
      workerState.history = nextHistory;
      workerState.apifoxConfig = nextApifoxConfig;
      if (mockServer.getState().running) mockServer.updateRoutes(workerState.collections);
      return await buildBootstrapPayload(workerState.activeCollectionId);
    }

    case 'state.syncChunk': {
      const syncId = typeof input.syncId === 'string' ? input.syncId.trim() : '';
      const index =
        typeof input.index === 'number' && Number.isInteger(input.index) ? input.index : -1;
      const total =
        typeof input.total === 'number' && Number.isInteger(input.total) ? input.total : 0;
      const data = typeof input.data === 'string' ? input.data : '';
      if (!syncId || total < 1 || total > 500 || index < 0 || index >= total) {
        throw new Error('Invalid state.syncChunk payload.');
      }
      const now = Date.now();
      prunePendingSyncBuffers(now);
      let buf = pendingSyncBuffers.get(syncId);
      if (!buf) {
        if (pendingSyncBuffers.size >= MAX_PENDING_SYNC_BUFFERS) {
          const oldest = pendingSyncBuffers.keys().next().value;
          if (oldest !== undefined) pendingSyncBuffers.delete(oldest);
        }
        buf = { total, chunks: new Array(total), received: 0, totalBytes: 0, updatedAt: now };
        pendingSyncBuffers.set(syncId, buf);
      } else if (buf.total !== total) {
        throw new Error('Mismatched chunk total for state.syncChunk.');
      }
      const prevLen = buf.chunks[index]?.length ?? 0;
      const nextBytes = buf.totalBytes - prevLen + data.length;
      if (nextBytes > MAX_PENDING_SYNC_BYTES) {
        pendingSyncBuffers.delete(syncId);
        throw new Error('Chunked state.sync payload exceeds safety limit.');
      }
      if (buf.chunks[index] === undefined) {
        buf.received += 1;
      }
      buf.chunks[index] = data;
      buf.totalBytes = nextBytes;
      buf.updatedAt = now;
      return { ok: true, received: buf.received, total: buf.total };
    }

    case 'state.sync': {
      const syncId = typeof input.syncId === 'string' ? input.syncId.trim() : '';
      const allowCollectionReplace =
        !workerState.studioDb || workerState.studioDb.isEmpty() || input.forceReplaceAll === true;
      let incomingCollections: ApiCollection[] | null = null;
      if (syncId) {
        const buf = pendingSyncBuffers.get(syncId);
        pendingSyncBuffers.delete(syncId);
        if (!buf || buf.received !== buf.total || buf.chunks.some((c) => typeof c !== 'string')) {
          throw new Error('Incomplete chunked state.sync buffer.');
        }
        const parsedCols = JSON.parse(buf.chunks.join('')) as unknown;
        if (!Array.isArray(parsedCols)) {
          throw new Error('Chunked state.sync collections payload must be an array.');
        }
        incomingCollections = parsedCols as ApiCollection[];
      } else if (Array.isArray(input.collections)) {
        incomingCollections = input.collections as ApiCollection[];
      }
      if (incomingCollections && allowCollectionReplace) {
        workerState.collections = incomingCollections;
      }
      if (Array.isArray(input.environments)) {
        workerState.environments = (input.environments as ApiEnvironment[]).map((env) => ({
          ...env,
          variables: (env.variables ?? []).map((v) => ({
            ...v,
            value: v.secret ? '' : v.value,
          })),
        }));
      }
      if (typeof input.activeEnvId === 'string' || input.activeEnvId === null) {
        workerState.activeEnvId = input.activeEnvId;
      }
      if (Array.isArray(input.history)) {
        workerState.history = (input.history as HistoryEntry[]).slice(0, MAX_HISTORY_ENTRIES);
      }
      if (Array.isArray(input.cookies)) {
        workerState.cookies = sanitizeCookieJarEntries(input.cookies);
      }
      if (input.apifox && typeof input.apifox === 'object') {
        const cfg = input.apifox as Partial<ApifoxConfig>;
        workerState.apifoxConfig = {
          baseUrl: cfg.baseUrl || workerState.apifoxConfig.baseUrl || 'https://api.apifox.com',
          projectId: cfg.projectId ?? workerState.apifoxConfig.projectId,
          branchId: cfg.branchId,
          folderId: cfg.folderId,
          locale: cfg.locale || 'zh-CN',
          hasToken: workerState.apifoxConfig.hasToken,
          lastSyncedAt: cfg.lastSyncedAt ?? workerState.apifoxConfig.lastSyncedAt,
        };
      }
      if (workerState.studioDb) {
        if (allowCollectionReplace && incomingCollections) {
          workerState.studioDb.replaceAllState({
            collections: workerState.collections,
            environments: workerState.environments,
            activeEnvironmentId: workerState.activeEnvId,
            activeCollectionId: workerState.activeCollectionId,
            apifoxConfig: workerState.apifoxConfig,
            cookieJar: workerState.cookies,
            history: workerState.history,
          });
        } else {
          if (Array.isArray(input.environments)) {
            workerState.studioDb.replaceEnvironments(workerState.environments);
          }
          if (typeof input.activeEnvId === 'string' || input.activeEnvId === null) {
            workerState.studioDb.setMeta('activeEnvironmentId', workerState.activeEnvId);
          }
          if (Array.isArray(input.history)) {
            workerState.studioDb.replaceHistory(workerState.history);
          }
          if (Array.isArray(input.cookies)) {
            workerState.studioDb.setMeta('cookieJar', workerState.cookies);
          }
          if (input.apifox && typeof input.apifox === 'object') {
            workerState.studioDb.setMeta('apifoxConfig', workerState.apifoxConfig);
          }
        }
      }
      if (mockServer.getState().running) {
        mockServer.updateRoutes(workerState.collections);
      }
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }
    default:
      throw new Error(`Unhandled collections/schemas RPC: ${method}`);
  }
}
