/**
 * @file examples/plugins/api-studio/src/client/store/hydration.ts
 * @implementation 管理 API Studio 工作区冷启动水合、按需加载集合/端点/Schema、状态快照应用与 Worker 同步。
 * @updated 2026-12-27T05:25:00-06:00
 */

import {
  MAX_HISTORY_ENTRIES,
  STORAGE_HISTORY_KEY,
  STORAGE_STATE_KEY,
  type ApiCollection,
  type ApiEndpoint,
  type ApiEnvironment,
  type ApifoxConfig,
  type CollectionIndexPayload,
  type CollectionSummary,
  type CookieJarEntry,
  type HistoryEntry,
  type PersistedPluginState,
  type WorkspaceBootstrapPayload,
  type WorkspaceSnapshot,
  type WsSessionState,
} from '../../shared/types.js';
import { materializeEndpointForCase } from '../../shared/cases.js';
import {
  createDefaultEnvironment,
  createScratchTab,
  scopeForProject,
  stripSecretsFromEnvs,
  summaryToCollection,
} from './storage-helpers.js';
import {
  callWorkerStateSync as callWorkerStateSyncImpl,
  loadChunkedCollections,
  migrateLegacyKvToSqlite,
  persistStoreState,
} from './hydration-storage.js';
import { registerWorkerEventSubscription } from './hydration-events.js';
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
    return callWorkerStateSyncImpl(runtime, syncPayload, targetProjectId);
  }

  async function persistState(
    next?: Partial<PersistedPluginState>,
    nextHistory?: HistoryEntry[],
  ): Promise<void> {
    return persistStoreState(runtime, next, nextHistory);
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
    return registerWorkerEventSubscription(runtime, projectId, seq, {
      applyBootstrap,
      applySnapshot,
      persistState,
    });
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
        const activeBootstrap = await migrateLegacyKvToSqlite(runtime, bootstrap, projectId, scope);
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
        const loaded = await loadChunkedCollections(runtime, stored.collectionManifest, scope);
        for (const item of loaded.rawEntries) {
          runtime.refs.lastPersistedChunks.set(item.id, {
            json: item.json,
            chunkCount: item.chunkCount,
          });
        }
        hydratedCollections = loaded.collections;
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
