/**
 * @file examples/plugins/api-studio/src/client/store/hydration.ts
 * @implementation 管理 API Studio 工作区冷启动水合、按需加载集合/端点/Schema、分片持久化、Worker 事件订阅与状态同步。
 * @updated 2026-12-26
 */

import {
  MAX_HISTORY_ENTRIES,
  MAX_SSE_AGGREGATED_CHARS,
  MAX_SSE_EVENTS,
  MAX_WS_MESSAGES,
  STORAGE_HISTORY_KEY,
  STORAGE_STATE_KEY,
  type ApiCollection,
  type ApiEndpoint,
  type ApiEnvironment,
  type ApifoxConfig,
  type CollectionIndexPayload,
  type CookieJarEntry,
  type CollectionSummary,
  type DataModelIndexItem,
  type HistoryEntry,
  type MockServerState,
  type PersistedPluginState,
  type SseEventPayload,
  type WorkspaceBootstrapPayload,
  type WorkspaceSnapshot,
  type WsEventPayload,
  type WsFrameRecord,
  type WsSessionState,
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
import { materializeEndpointForCase } from '../../shared/cases.js';
import {
  createDefaultEnvironment,
  createScratchTab,
  indexItemToStubEndpoint,
  sanitizeCollectionsForStorage,
  scopeForProject,
  stripSecretsFromEnvs,
  summaryToCollection,
} from './storage-helpers.js';
import type { StoreHydration, StoreRuntime } from './types.js';

export function createStoreHydration(runtime: StoreRuntime): StoreHydration {
  function applyBootstrap(bootstrap: WorkspaceBootstrapPayload): void {
    runtime.refs.workerStorageMode = bootstrap.storageMode;
    runtime.refs.loadedCollectionIndexIds.clear();
    runtime.refs.hydratedEndpointIds.clear();
    runtime.refs.loadedSchemaMapIds.clear();
    const counts: Record<string, number> = {};
    const projectedCollections = bootstrap.collections.map((summary) => {
      counts[summary.id] = summary.endpointCount;
      const matchesActive =
        bootstrap.activeCollectionIndex &&
        bootstrap.activeCollectionIndex.collection.id === summary.id;
      if (matchesActive) {
        runtime.refs.loadedCollectionIndexIds.add(summary.id);
      }
      return summaryToCollection(summary, matchesActive ? bootstrap.activeCollectionIndex : null);
    });
    const envs =
      bootstrap.environments.length > 0 ? bootstrap.environments : [createDefaultEnvironment()];
    runtime.refs.collectionsVersion += 1;
    runtime.setState({
      storageMode: bootstrap.storageMode,
      collections: projectedCollections,
      collectionEndpointCounts: counts,
      schemasByCollection: bootstrap.activeCollectionIndex?.collection.id
        ? {
            [bootstrap.activeCollectionIndex.collection.id]:
              bootstrap.activeCollectionIndex.schemas ?? [],
          }
        : {},
      schemaMapByCollection: {},
      schemaTabs: [],
      activeSchemaTabId: null,
      activeCollectionId: bootstrap.activeCollectionId ?? projectedCollections[0]?.id ?? null,
      environments: envs,
      activeEnvId: bootstrap.activeEnvironmentId ?? envs[0]?.id ?? null,
      cookies: bootstrap.cookieJar ?? [],
      apifox: bootstrap.apifoxConfig ?? runtime.getState().apifox,
      history: bootstrap.history ?? [],
      mock: bootstrap.mock ?? runtime.getState().mock,
    });
    const initColId = bootstrap.activeCollectionId ?? projectedCollections[0]?.id ?? null;
    if (initColId) void ensureSchemaMapLoaded(initColId);
  }

  async function ensureEndpointHydrated(
    collectionId: string,
    endpointId: string,
  ): Promise<ApiEndpoint | null> {
    if (
      runtime.refs.workerStorageMode !== 'sqlite' ||
      runtime.refs.hydratedEndpointIds.has(endpointId)
    ) {
      return (
        runtime
          .getState()
          .collections.find((c) => c.id === collectionId)
          ?.endpoints.find((e) => e.id === endpointId) ?? null
      );
    }
    const existingPromise = runtime.refs.inflightEndpointLoads.get(endpointId);
    if (existingPromise) return existingPromise;

    const loadPromise = runtime.sdk.worker
      .call<{ collectionId: string; collectionName: string; endpoint: ApiEndpoint }>(
        'endpoints.get',
        { endpointId },
        { projectId: runtime.getState().projectId },
      )
      .then((res) => {
        if (!res?.endpoint) return null;
        runtime.refs.hydratedEndpointIds.add(endpointId);
        const fullEp = res.endpoint;
        const nextCollections = runtime.getState().collections.map((c) =>
          c.id === collectionId
            ? {
                ...c,
                endpoints: c.endpoints.map((e) => (e.id === endpointId ? fullEp : e)),
              }
            : c,
        );
        const nextTabs = runtime.getState().tabs.map((t) => {
          if (t.endpoint.id !== endpointId || t.dirty) return t;
          if (t.activeCaseId) {
            const matchedCase = fullEp.cases?.find((c) => c.id === t.activeCaseId);
            return matchedCase
              ? { ...t, endpoint: materializeEndpointForCase(structuredClone(fullEp), matchedCase) }
              : t;
          }
          return { ...t, endpoint: structuredClone(fullEp) };
        });
        runtime.setState({ collections: nextCollections, tabs: nextTabs });
        return fullEp;
      })
      .catch(() => null)
      .finally(() => {
        runtime.refs.inflightEndpointLoads.delete(endpointId);
      });
    runtime.refs.inflightEndpointLoads.set(endpointId, loadPromise);
    return loadPromise;
  }

  async function ensureCollectionIndexLoaded(collectionId: string): Promise<void> {
    if (
      runtime.refs.workerStorageMode !== 'sqlite' ||
      runtime.refs.loadedCollectionIndexIds.has(collectionId)
    )
      return;
    try {
      const payload = await runtime.sdk.worker.call<CollectionIndexPayload>(
        'collections.getIndex',
        { collectionId },
        { projectId: runtime.getState().projectId },
      );
      if (!payload?.collection) return;
      runtime.refs.loadedCollectionIndexIds.add(collectionId);
      const nextCols = runtime
        .getState()
        .collections.map((c) =>
          c.id === collectionId ? summaryToCollection(payload.collection, payload) : c,
        );
      runtime.refs.collectionsVersion += 1;
      runtime.setState({
        collections: nextCols,
        collectionEndpointCounts: {
          ...runtime.getState().collectionEndpointCounts,
          [collectionId]: payload.collection.endpointCount,
        },
        schemasByCollection: {
          ...runtime.getState().schemasByCollection,
          [collectionId]: payload.schemas ?? [],
        },
      });
      void ensureSchemaMapLoaded(collectionId);
    } catch {
      /* Ignore transient fetch failure when switching collections */
    }
  }

  async function ensureSchemaMapLoaded(
    collectionId: string | null | undefined,
    force = false,
  ): Promise<Record<string, Record<string, unknown>>> {
    if (!collectionId || runtime.refs.workerStorageMode !== 'sqlite') {
      const memCol = runtime.getState().collections.find((c) => c.id === collectionId);
      const map = Object.create(null) as Record<string, Record<string, unknown>>;
      for (const s of memCol?.schemas ?? []) {
        Object.defineProperty(map, s.name, {
          value: s.schema,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return map;
    }
    if (!force && runtime.refs.loadedSchemaMapIds.has(collectionId)) {
      return runtime.getState().schemaMapByCollection[collectionId] ?? {};
    }
    const existing = runtime.refs.inflightSchemaMaps.get(collectionId);
    if (!force && existing) return existing;
    const reqProject = runtime.getState().projectId;
    const promise = runtime.sdk.worker
      .call<{ schemas?: Record<string, Record<string, unknown>> }>(
        'schemas.getMap',
        { collectionId },
        { projectId: reqProject },
      )
      .then((res) => {
        const map = res?.schemas ?? {};
        if (runtime.getState().projectId !== reqProject) return map;
        runtime.refs.loadedSchemaMapIds.add(collectionId);
        runtime.setState({
          schemaMapByCollection: {
            ...runtime.getState().schemaMapByCollection,
            [collectionId]: map,
          },
        });
        return map;
      })
      .catch(() => runtime.getState().schemaMapByCollection[collectionId] ?? {})
      .finally(() => {
        runtime.refs.inflightSchemaMaps.delete(collectionId);
      });
    runtime.refs.inflightSchemaMaps.set(collectionId, promise);
    return promise;
  }

  async function callWorkerStateSync(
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

  async function persistState(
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

  function applySnapshot(
    snapshot: Omit<WorkspaceSnapshot, 'collections'> & { collections?: ApiCollection[] },
    options?: { preserveCollections?: boolean },
  ): void {
    const envs =
      snapshot.environments && snapshot.environments.length > 0
        ? snapshot.environments
        : [createDefaultEnvironment()];
    const preserveCols =
      Boolean(options?.preserveCollections) ||
      (runtime.refs.workerStorageMode === 'sqlite' && !Array.isArray(snapshot.collections));
    const nextCols = preserveCols ? runtime.getState().collections : (snapshot.collections ?? []);
    const activeColStillExists =
      runtime.getState().activeCollectionId !== null &&
      nextCols.some((c) => c.id === runtime.getState().activeCollectionId);
    runtime.setState({
      ...(preserveCols
        ? {}
        : {
            collections: nextCols,
            activeCollectionId: activeColStillExists
              ? runtime.getState().activeCollectionId
              : (nextCols[0]?.id ?? null),
          }),
      environments: envs,
      activeEnvId: snapshot.activeEnvId ?? envs[0]?.id ?? null,
      history: snapshot.history ?? [],
      cookies: snapshot.cookies ?? runtime.getState().cookies,
      apifox: snapshot.apifox ?? runtime.getState().apifox,
      mock: snapshot.mock ?? runtime.getState().mock,
      cliTools: snapshot.cliTools ?? runtime.getState().cliTools,
    });
  }

  function applyCompactCollectionUpdate(
    summaries: CollectionSummary[],
    activeIndex: CollectionIndexPayload | null | undefined,
    preferredActiveId?: string | null,
  ): ApiCollection[] {
    const targetActiveId =
      preferredActiveId !== undefined
        ? preferredActiveId
        : (activeIndex?.collection.id ??
          runtime.getState().activeCollectionId ??
          summaries[0]?.id ??
          null);
    if (activeIndex?.collection.id) {
      runtime.refs.loadedCollectionIndexIds.add(activeIndex.collection.id);
      for (const ep of activeIndex.endpoints) {
        runtime.refs.hydratedEndpointIds.delete(ep.id);
      }
    }
    const counts: Record<string, number> = {};
    const projectedCols = summaries.map((summary) => {
      counts[summary.id] = summary.endpointCount;
      if (activeIndex && summary.id === activeIndex.collection.id) {
        return summaryToCollection(summary, activeIndex);
      }
      const existing = runtime.getState().collections.find((c) => c.id === summary.id);
      return existing && runtime.refs.loadedCollectionIndexIds.has(summary.id)
        ? existing
        : summaryToCollection(summary, null);
    });
    runtime.refs.collectionsVersion += 1;
    const nextSchemasByCol = { ...runtime.getState().schemasByCollection };
    if (activeIndex?.collection.id) {
      nextSchemasByCol[activeIndex.collection.id] = activeIndex.schemas ?? [];
    }
    runtime.setState({
      collections: projectedCols,
      collectionEndpointCounts: counts,
      schemasByCollection: nextSchemasByCol,
      activeCollectionId: targetActiveId,
    });
    if (activeIndex?.collection.id) {
      void ensureSchemaMapLoaded(activeIndex.collection.id, true);
    }
    return projectedCols;
  }

  async function registerWorkerEventListener(
    projectId: string | null,
    seq: number,
  ): Promise<(() => void) | null> {
    return runtime.sdk.worker
      .onEvent(
        (ev) => {
          if (runtime.refs.disposed || seq !== runtime.refs.hydrateSeq) return;
          if (ev.event === 'mock.status' && ev.payload && typeof ev.payload === 'object') {
            runtime.setState({ mock: ev.payload as MockServerState });
          } else if (ev.event === 'ws.event' && ev.payload && typeof ev.payload === 'object') {
            const wsEv = ev.payload as WsEventPayload;
            if (wsEv.type === 'state' && wsEv.state) {
              runtime.setState({ ws: wsEv.state });
            } else if (wsEv.type === 'frame' && wsEv.frame) {
              const exists = runtime.getState().ws.messages.some((m) => m.id === wsEv.frame.id);
              if (!exists) {
                runtime.setState({
                  ws: {
                    ...runtime.getState().ws,
                    messages: [...runtime.getState().ws.messages, wsEv.frame].slice(
                      -MAX_WS_MESSAGES,
                    ),
                  },
                });
              }
            }
          } else if (ev.event === 'sse.event' && ev.payload && typeof ev.payload === 'object') {
            const sseEv = ev.payload as SseEventPayload;
            if (sseEv.type === 'state' && sseEv.state) {
              runtime.setState({ sse: sseEv.state });
            } else if (sseEv.type === 'event' && sseEv.event) {
              const exists = runtime.getState().sse.events.some((m) => m.id === sseEv.event.id);
              if (!exists) {
                runtime.setState({
                  sse: {
                    ...runtime.getState().sse,
                    ttftMs: sseEv.stats.ttftMs,
                    durationMs: sseEv.stats.durationMs,
                    totalBytes: sseEv.stats.totalBytes,
                    eventCount: sseEv.stats.eventCount,
                    droppedEvents: sseEv.stats.droppedEvents,
                    aggregatedText: sseEv.event.llmDelta
                      ? (runtime.getState().sse.aggregatedText + sseEv.event.llmDelta).slice(
                          0,
                          MAX_SSE_AGGREGATED_CHARS,
                        )
                      : runtime.getState().sse.aggregatedText,
                    aggregatedReasoning: sseEv.event.llmReasoningDelta
                      ? (
                          runtime.getState().sse.aggregatedReasoning + sseEv.event.llmReasoningDelta
                        ).slice(0, MAX_SSE_AGGREGATED_CHARS)
                      : runtime.getState().sse.aggregatedReasoning,
                    ...(sseEv.stats.aggregatedTruncated ? { aggregatedTruncated: true } : {}),
                    events: [...runtime.getState().sse.events, sseEv.event].slice(-MAX_SSE_EVENTS),
                  },
                });
              }
            }
          } else if (ev.event === 'state.updated') {
            if (runtime.refs.workerStorageMode === 'sqlite') {
              void runtime.sdk.worker
                .call<WorkspaceBootstrapPayload>('workspace.bootstrap', {}, { projectId })
                .then((fresh) => {
                  if (
                    !runtime.refs.disposed &&
                    seq === runtime.refs.hydrateSeq &&
                    fresh &&
                    fresh.storageMode === 'sqlite'
                  ) {
                    applyBootstrap(fresh);
                  }
                })
                .catch(() => undefined);
            } else {
              void runtime.sdk.worker
                .call<WorkspaceSnapshot>('state.get', {}, { projectId })
                .then((fresh) => {
                  if (!runtime.refs.disposed && seq === runtime.refs.hydrateSeq) {
                    applySnapshot(fresh);
                    void persistState(fresh, fresh.history);
                  }
                })
                .catch(() => undefined);
            }
          }
        },
        { projectId },
      )
      .catch(() => null);
  }

  async function hydrateForProject(projectId: string | null): Promise<void> {
    const key = projectId ?? '__global__';
    if (runtime.refs.loadedProjectKey === key) return;
    runtime.refs.loadedProjectKey = key;
    const seq = ++runtime.refs.hydrateSeq;

    runtime.refs.activeStreamSub?.cancel();
    runtime.refs.activeStreamSub = null;
    runtime.refs.unsubWorkerEvents?.();
    runtime.refs.unsubWorkerEvents = null;

    runtime.refs.loadedSchemaMapIds.clear();
    runtime.refs.inflightSchemaMaps.clear();
    const freshTab = createScratchTab();
    runtime.setState({
      projectId,
      loading: true,
      error: null,
      tabs: [freshTab],
      activeTabId: freshTab.tabId,
      schemaTabs: [],
      activeSchemaTabId: null,
      schemasByCollection: {},
      schemaMapByCollection: {},
      batchRun: null,
      exportCollectionId: null,
      ws: {
        status: 'disconnected',
        url: '',
        redactedUrl: '',
        messages: [],
      },
      sse: {
        status: 'idle',
        method: 'GET',
        url: '',
        redactedUrl: '',
        totalBytes: 0,
        eventCount: 0,
        droppedEvents: 0,
        aggregatedText: '',
        aggregatedReasoning: '',
        events: [],
      },
      sseDraft: null,
      graphqlSchemas: {},
      graphqlIntrospectingTabId: null,
      graphqlSchemaErrors: {},
    });
    const scope = scopeForProject(projectId);

    try {
      const bootstrap = await runtime.sdk.worker
        .call<WorkspaceBootstrapPayload>('workspace.bootstrap', {}, { projectId })
        .catch(() => null);

      if (bootstrap && bootstrap.storageMode === 'sqlite') {
        let activeBootstrap = bootstrap;
        // One-time lossless migration from legacy KV (including chunked collections) into SQLite
        if (bootstrap.collections.length === 0 && !bootstrap.migratedFromKv) {
          const [legacyStateItem, legacyHistoryItem] = await Promise.all([
            runtime.sdk.storage.get(STORAGE_STATE_KEY, scope).catch(() => null),
            runtime.sdk.storage.get(STORAGE_HISTORY_KEY, scope).catch(() => null),
          ]);
          const legacyStored = (legacyStateItem?.value ??
            null) as Partial<PersistedPluginState> | null;
          const legacyHistory = Array.isArray(legacyHistoryItem?.value)
            ? (legacyHistoryItem.value as HistoryEntry[]).slice(0, MAX_HISTORY_ENTRIES)
            : [];
          let legacyCols: ApiCollection[] = Array.isArray(legacyStored?.collections)
            ? legacyStored.collections
            : [];
          let anyChunkFailed = false;
          const migratedManifestEntries: Array<{ id: string; chunkCount: number }> = [];
          if (
            Array.isArray(legacyStored?.collectionManifest) &&
            legacyStored.collectionManifest.length > 0
          ) {
            const loaded: ApiCollection[] = [];
            for (const entry of legacyStored.collectionManifest) {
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
                  const parsedCol = JSON.parse(parts.join('')) as ApiCollection;
                  if (parsedCol && typeof parsedCol.id === 'string') {
                    loaded.push(parsedCol);
                    migratedManifestEntries.push({ id: entry.id, chunkCount: entry.chunkCount });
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
            legacyCols = loaded;
          }
          const legacyEnvs = Array.isArray(legacyStored?.environments)
            ? stripSecretsFromEnvs(legacyStored.environments)
            : [];
          const legacyCookies = Array.isArray(legacyStored?.cookies) ? legacyStored.cookies : [];
          if (
            legacyCols.length > 0 ||
            legacyHistory.length > 0 ||
            legacyEnvs.length > 0 ||
            legacyCookies.length > 0
          ) {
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
            if (migrated) {
              activeBootstrap = migrated;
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
            }
          }
        }

        if (runtime.refs.disposed || seq !== runtime.refs.hydrateSeq) return;
        applyBootstrap(activeBootstrap);
        void runtime.sdk.worker
          .call<WsSessionState>('ws.getState', {}, { projectId })
          .then((ws) => {
            if (
              !runtime.refs.disposed &&
              seq === runtime.refs.hydrateSeq &&
              ws &&
              typeof ws.status === 'string'
            ) {
              runtime.setState({ ws });
            }
          })
          .catch(() => undefined);
        runtime.setState({ loading: false });

        runtime.refs.unsubWorkerEvents = await registerWorkerEventListener(projectId, seq);
        return;
      }

      runtime.refs.workerStorageMode = 'memory';
      const [storedStateItem, storedHistoryItem] = await Promise.all([
        runtime.sdk.storage.get(STORAGE_STATE_KEY, scope).catch(() => null),
        runtime.sdk.storage.get(STORAGE_HISTORY_KEY, scope).catch(() => null),
      ]);

      runtime.refs.lastPersistedChunks.clear();
      const stored = (storedStateItem?.value ?? null) as Partial<PersistedPluginState> | null;
      const storedHistory = Array.isArray(storedHistoryItem?.value)
        ? (storedHistoryItem.value as HistoryEntry[]).slice(0, MAX_HISTORY_ENTRIES)
        : [];

      let hydratedCollections: ApiCollection[] = Array.isArray(stored?.collections)
        ? stored.collections
        : [];
      if (Array.isArray(stored?.collectionManifest) && stored.collectionManifest.length > 0) {
        const loaded: ApiCollection[] = [];
        for (const entry of stored.collectionManifest) {
          if (
            !entry ||
            typeof entry.id !== 'string' ||
            typeof entry.chunkCount !== 'number' ||
            entry.chunkCount < 1
          ) {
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
                loaded.push(parsedCol);
                runtime.refs.lastPersistedChunks.set(parsedCol.id, {
                  json: joined,
                  chunkCount: entry.chunkCount,
                });
              }
            } catch {
              // Skip corrupted chunked collection without crashing workspace hydration
            }
          }
        }
        hydratedCollections = loaded;
      }

      const envs =
        Array.isArray(stored?.environments) && stored.environments.length > 0
          ? stored.environments
          : [createDefaultEnvironment()];

      const snapshot = await callWorkerStateSync(
        {
          collections: hydratedCollections,
          environments: stripSecretsFromEnvs(envs),
          activeEnvId: stored?.activeEnvId ?? envs[0]?.id ?? null,
          history: storedHistory,
          cookies: Array.isArray(stored?.cookies) ? stored.cookies : [],
          apifox: stored?.apifox ?? runtime.getState().apifox,
        },
        projectId,
      );

      if (runtime.refs.disposed || seq !== runtime.refs.hydrateSeq) return;
      applySnapshot(snapshot);
      void runtime.sdk.worker
        .call<WsSessionState>('ws.getState', {}, { projectId })
        .then((ws) => {
          if (
            !runtime.refs.disposed &&
            seq === runtime.refs.hydrateSeq &&
            ws &&
            typeof ws.status === 'string'
          ) {
            runtime.setState({ ws });
          }
        })
        .catch(() => undefined);
      runtime.setState({ loading: false });

      runtime.refs.unsubWorkerEvents = await registerWorkerEventListener(projectId, seq);
    } catch (err) {
      if (runtime.refs.disposed || seq !== runtime.refs.hydrateSeq) return;
      runtime.setState({
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async function syncToWorker(
    nextCollections = runtime.getState().collections,
    nextEnvs = runtime.getState().environments,
    nextActiveEnvId = runtime.getState().activeEnvId,
    nextHistory = runtime.getState().history,
  ): Promise<void> {
    runtime.refs.collectionsVersion += 1;
    if (runtime.refs.workerStorageMode === 'sqlite') {
      await runtime.sdk.worker.call(
        'environments.save',
        {
          environments: stripSecretsFromEnvs(nextEnvs),
          activeEnvironmentId: nextActiveEnvId,
        },
        { projectId: runtime.getState().projectId },
      );
      return;
    }
    await persistState(
      { collections: nextCollections, environments: nextEnvs, activeEnvId: nextActiveEnvId },
      nextHistory,
    );
    const snapshot = await callWorkerStateSync(
      {
        collections: nextCollections,
        environments: stripSecretsFromEnvs(nextEnvs),
        activeEnvId: nextActiveEnvId,
        history: nextHistory,
      },
      runtime.getState().projectId,
    );
    applySnapshot(snapshot);
  }

  return {
    applyBootstrap,
    ensureEndpointHydrated,
    ensureCollectionIndexLoaded,
    ensureSchemaMapLoaded,
    callWorkerStateSync,
    persistState,
    applySnapshot,
    applyCompactCollectionUpdate,
    registerWorkerEventListener,
    hydrateForProject,
    syncToWorker,
  };
}
