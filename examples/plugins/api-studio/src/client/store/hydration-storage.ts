/**
 * @file examples/plugins/api-studio/src/client/store/hydration-storage.ts
 * @implementation 管理 API Studio 分片集合加载、Worker 同步分片传输、KV 持久化与一次性无损 KV→SQLite 迁移。
 * @updated 2026-12-27T05:25:00-06:00
 */

import {
  MAX_HISTORY_ENTRIES,
  STORAGE_HISTORY_KEY,
  STORAGE_STATE_KEY,
  type ApiCollection,
  type ApiEnvironment,
  type ApifoxConfig,
  type CookieJarEntry,
  type HistoryEntry,
  type PersistedPluginState,
  type WorkspaceBootstrapPayload,
  type WorkspaceSnapshot,
} from '../../shared/types.js';
import {
  STORAGE_CHUNK_MAX_BYTES,
  STORAGE_INLINE_THRESHOLD_BYTES,
  WORKER_SYNC_CHUNK_MAX_BYTES,
  WORKER_SYNC_INLINE_THRESHOLD_BYTES,
  buildCollectionChunkKey,
  splitStringForJsonStorage,
  utf8ByteLength,
  type CollectionChunkManifestEntry,
} from '../../shared/storage-chunks.js';
import {
  sanitizeCollectionsForStorage,
  scopeForProject,
  stripSecretsFromEnvs,
} from './storage-helpers.js';
import type { StoreRuntime } from './types.js';

export interface LoadedChunkedCollectionsResult {
  collections: ApiCollection[];
  migratedManifestEntries: Array<{ id: string; chunkCount: number }>;
  rawEntries: Array<{ id: string; json: string; chunkCount: number }>;
  anyChunkFailed: boolean;
}

export async function loadChunkedCollections(
  runtime: StoreRuntime,
  manifest: CollectionChunkManifestEntry[],
  scope: string,
): Promise<LoadedChunkedCollectionsResult> {
  const collections: ApiCollection[] = [];
  const migratedManifestEntries: Array<{ id: string; chunkCount: number }> = [];
  const rawEntries: Array<{ id: string; json: string; chunkCount: number }> = [];
  let anyChunkFailed = false;

  for (const entry of manifest) {
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      typeof entry.chunkCount !== 'number' ||
      entry.chunkCount < 1
    ) {
      anyChunkFailed = true;
      continue;
    }
    const parts: string[] = [];
    let ok = true;
    for (let i = 0; i < entry.chunkCount; i += 6) {
      const count = Math.min(6, entry.chunkCount - i);
      const batch = await Promise.all(
        Array.from({ length: count }, (_, offset) =>
          runtime.sdk.storage
            .get(buildCollectionChunkKey(entry.id, i + offset), scope)
            .catch(() => null),
        ),
      );
      for (const item of batch) {
        if (typeof item?.value !== 'string') {
          ok = false;
          break;
        }
        parts.push(item.value);
      }
      if (!ok) break;
    }
    if (ok && parts.length === entry.chunkCount) {
      try {
        const joined = parts.join('');
        const parsedCol = JSON.parse(joined) as ApiCollection;
        if (parsedCol && typeof parsedCol.id === 'string') {
          collections.push(parsedCol);
          migratedManifestEntries.push({ id: entry.id, chunkCount: entry.chunkCount });
          rawEntries.push({ id: parsedCol.id, json: joined, chunkCount: entry.chunkCount });
        } else {
          anyChunkFailed = true;
        }
      } catch {
        anyChunkFailed = true;
      }
    } else {
      anyChunkFailed = true;
    }
  }

  return { collections, migratedManifestEntries, rawEntries, anyChunkFailed };
}

export async function callWorkerStateSync(
  runtime: StoreRuntime,
  syncPayload: {
    collections: ApiCollection[];
    environments: ApiEnvironment[];
    activeEnvId: string | null;
    history: HistoryEntry[];
    cookies?: CookieJarEntry[];
    apifox?: ApifoxConfig;
  },
  targetProjectId: string | null,
): Promise<WorkspaceSnapshot> {
  const colsJson = JSON.stringify(syncPayload.collections);
  if (utf8ByteLength(colsJson) <= WORKER_SYNC_INLINE_THRESHOLD_BYTES) {
    return await runtime.sdk.worker.call<WorkspaceSnapshot>('state.sync', syncPayload, {
      projectId: targetProjectId,
    });
  }
  const chunks = splitStringForJsonStorage(colsJson, WORKER_SYNC_CHUNK_MAX_BYTES);
  const syncId = `sync-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  for (let i = 0; i < chunks.length; i += 1) {
    await runtime.sdk.worker.call(
      'state.syncChunk',
      { syncId, index: i, total: chunks.length, data: chunks[i] },
      { projectId: targetProjectId },
    );
  }
  const { collections: _omitted, ...rest } = syncPayload;
  return await runtime.sdk.worker.call<WorkspaceSnapshot>(
    'state.sync',
    { syncId, ...rest },
    { projectId: targetProjectId },
  );
}

export async function persistStoreState(
  runtime: StoreRuntime,
  next?: Partial<PersistedPluginState>,
  nextHistory?: HistoryEntry[],
): Promise<void> {
  if (runtime.refs.workerStorageMode === 'sqlite') {
    // Worker SQLite is the single source of truth; skip writing collections to 256KB KV.
    return;
  }
  const scope = scopeForProject(runtime.getState().projectId);
  const { safeCollections, extractedSecrets } = sanitizeCollectionsForStorage(
    next?.collections ?? runtime.getState().collections,
  );
  const failedSecretEndpoints = new Set<string>();
  for (const item of extractedSecrets) {
    try {
      await runtime.sdk.worker.call(
        'secrets.setEndpointAuth',
        { endpointId: item.endpointId, value: item.value },
        { projectId: runtime.getState().projectId },
      );
    } catch (err) {
      failedSecretEndpoints.add(item.endpointId);
      const msg = err instanceof Error ? err.message : String(err);
      runtime.sdk.ui.toast({
        message: `API Studio secret save failed: ${msg}`,
        tone: 'error',
      });
    }
  }
  const finalCollections =
    failedSecretEndpoints.size === 0
      ? safeCollections
      : safeCollections.map((c) => ({
          ...c,
          endpoints: c.endpoints.map((ep) =>
            failedSecretEndpoints.has(ep.id) && ep.auth.type !== 'none'
              ? { ...ep, auth: { ...ep.auth, hasStoredSecret: false } }
              : ep,
          ),
        }));
  const safeEnvs = stripSecretsFromEnvs(next?.environments ?? runtime.getState().environments);
  const activeEnvIdVal =
    next?.activeEnvId !== undefined ? next.activeEnvId : runtime.getState().activeEnvId;
  const apifoxVal = next?.apifox ?? runtime.getState().apifox;
  const cookiesVal = next?.cookies ?? runtime.getState().cookies;

  try {
    const colsJson = JSON.stringify(finalCollections);
    if (utf8ByteLength(colsJson) <= STORAGE_INLINE_THRESHOLD_BYTES) {
      const payload: PersistedPluginState = {
        collections: finalCollections,
        environments: safeEnvs,
        activeEnvId: activeEnvIdVal,
        apifox: apifoxVal,
        cookies: cookiesVal,
      };
      await runtime.sdk.storage.put(STORAGE_STATE_KEY, payload, scope);
      // Clean up any previously chunked collections that were removed or shrank back inline
      if (
        runtime.refs.lastPersistedChunks.size > 0 &&
        typeof runtime.sdk.storage.delete === 'function'
      ) {
        const deletions: Promise<unknown>[] = [];
        for (const [oldColId, meta] of runtime.refs.lastPersistedChunks.entries()) {
          for (let i = 0; i < meta.chunkCount; i += 1) {
            deletions.push(
              runtime.sdk.storage
                .delete(buildCollectionChunkKey(oldColId, i), scope)
                .catch(() => undefined),
            );
          }
        }
        await Promise.all(deletions);
        runtime.refs.lastPersistedChunks.clear();
      }
    } else {
      const manifest: CollectionChunkManifestEntry[] = [];
      const activeColIds = new Set<string>();
      const staleKeysToDelete: string[] = [];

      for (const col of finalCollections) {
        activeColIds.add(col.id);
        const colJson = JSON.stringify(col);
        const prev = runtime.refs.lastPersistedChunks.get(col.id);
        if (prev && prev.json === colJson) {
          manifest.push({ id: col.id, chunkCount: prev.chunkCount });
          continue;
        }
        const chunks = splitStringForJsonStorage(colJson, STORAGE_CHUNK_MAX_BYTES);
        for (let i = 0; i < chunks.length; i += 6) {
          const batch = chunks.slice(i, i + 6);
          await Promise.all(
            batch.map((chunk, offset) =>
              runtime.sdk.storage.put(buildCollectionChunkKey(col.id, i + offset), chunk, scope),
            ),
          );
        }
        if (prev && prev.chunkCount > chunks.length) {
          for (let i = chunks.length; i < prev.chunkCount; i += 1) {
            staleKeysToDelete.push(buildCollectionChunkKey(col.id, i));
          }
        }
        runtime.refs.lastPersistedChunks.set(col.id, {
          json: colJson,
          chunkCount: chunks.length,
        });
        manifest.push({ id: col.id, chunkCount: chunks.length });
      }

      for (const [oldColId, prev] of Array.from(runtime.refs.lastPersistedChunks.entries())) {
        if (!activeColIds.has(oldColId)) {
          for (let i = 0; i < prev.chunkCount; i += 1) {
            staleKeysToDelete.push(buildCollectionChunkKey(oldColId, i));
          }
          runtime.refs.lastPersistedChunks.delete(oldColId);
        }
      }

      const payload: PersistedPluginState = {
        collections: [],
        collectionManifest: manifest,
        environments: safeEnvs,
        activeEnvId: activeEnvIdVal,
        apifox: apifoxVal,
        cookies: cookiesVal,
      };
      await runtime.sdk.storage.put(STORAGE_STATE_KEY, payload, scope);

      if (staleKeysToDelete.length > 0 && typeof runtime.sdk.storage.delete === 'function') {
        for (let i = 0; i < staleKeysToDelete.length; i += 6) {
          await Promise.all(
            staleKeysToDelete
              .slice(i, i + 6)
              .map((k) => runtime.sdk.storage.delete(k, scope).catch(() => undefined)),
          );
        }
      }
    }

    if (nextHistory) {
      await runtime.sdk.storage.put(
        STORAGE_HISTORY_KEY,
        nextHistory.slice(0, MAX_HISTORY_ENTRIES),
        scope,
      );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    runtime.sdk.ui.toast({
      message: `API Studio storage save failed: ${msg}`,
      tone: 'error',
    });
  }
}

export async function migrateLegacyKvToSqlite(
  runtime: StoreRuntime,
  bootstrap: WorkspaceBootstrapPayload,
  projectId: string | null,
  scope: string,
): Promise<WorkspaceBootstrapPayload> {
  if (bootstrap.collections.length > 0 || bootstrap.migratedFromKv) {
    return bootstrap;
  }
  const [legacyStateItem, legacyHistoryItem] = await Promise.all([
    runtime.sdk.storage.get(STORAGE_STATE_KEY, scope).catch(() => null),
    runtime.sdk.storage.get(STORAGE_HISTORY_KEY, scope).catch(() => null),
  ]);
  const legacyStored = (legacyStateItem?.value ?? null) as Partial<PersistedPluginState> | null;
  const legacyHistory = Array.isArray(legacyHistoryItem?.value)
    ? (legacyHistoryItem.value as HistoryEntry[]).slice(0, MAX_HISTORY_ENTRIES)
    : [];
  let legacyCols: ApiCollection[] = Array.isArray(legacyStored?.collections)
    ? legacyStored.collections
    : [];
  let anyChunkFailed = false;
  let migratedManifestEntries: Array<{ id: string; chunkCount: number }> = [];

  if (
    Array.isArray(legacyStored?.collectionManifest) &&
    legacyStored.collectionManifest.length > 0
  ) {
    const loaded = await loadChunkedCollections(runtime, legacyStored.collectionManifest, scope);
    legacyCols = loaded.collections;
    migratedManifestEntries = loaded.migratedManifestEntries;
    anyChunkFailed = loaded.anyChunkFailed;
  }

  const legacyEnvs = Array.isArray(legacyStored?.environments)
    ? stripSecretsFromEnvs(legacyStored.environments)
    : [];
  const legacyCookies = Array.isArray(legacyStored?.cookies) ? legacyStored.cookies : [];

  if (
    legacyCols.length === 0 &&
    legacyHistory.length === 0 &&
    legacyEnvs.length === 0 &&
    legacyCookies.length === 0
  ) {
    return bootstrap;
  }

  const migPayload = {
    collections: legacyCols,
    environments: legacyEnvs,
    activeEnvironmentId: legacyStored?.activeEnvId ?? null,
    cookies: legacyCookies,
    history: legacyHistory,
    apifoxConfig: legacyStored?.apifox,
  };
  const migJson = JSON.stringify(migPayload);
  let migrated: WorkspaceBootstrapPayload | null = null;
  try {
    if (utf8ByteLength(migJson) <= WORKER_SYNC_INLINE_THRESHOLD_BYTES) {
      migrated = await runtime.sdk.worker.call<WorkspaceBootstrapPayload>(
        'state.migrateFromKv',
        migPayload,
        { projectId },
      );
    } else {
      const syncId = `mig-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const chunks = splitStringForJsonStorage(migJson, WORKER_SYNC_CHUNK_MAX_BYTES);
      for (let i = 0; i < chunks.length; i += 1) {
        await runtime.sdk.worker.call(
          'state.syncChunk',
          { syncId, index: i, total: chunks.length, data: chunks[i] },
          { projectId },
        );
      }
      migrated = await runtime.sdk.worker.call<WorkspaceBootstrapPayload>(
        'state.migrateFromKv',
        { syncId },
        { projectId },
      );
    }
  } catch {
    migrated = null;
  }

  if (!migrated) {
    return bootstrap;
  }

  // Clean up legacy KV keys only for successfully migrated collections
  for (const entry of migratedManifestEntries) {
    for (let i = 0; i < entry.chunkCount; i += 1) {
      await runtime.sdk.storage
        .delete(buildCollectionChunkKey(entry.id, i), scope)
        .catch(() => undefined);
    }
  }
  if (!anyChunkFailed) {
    await runtime.sdk.storage.delete(STORAGE_STATE_KEY, scope).catch(() => undefined);
  }
  await runtime.sdk.storage.delete(STORAGE_HISTORY_KEY, scope).catch(() => undefined);
  return migrated;
}
