/**
 * @file examples/plugins/api-studio/src/client/store.ts
 * @implementation API Studio 前端 Store 组合根与公共类型出口：组装运行时状态、持久化水合、Mock/实时保活心跳与四大功能域动作模块。
 * @updated 2026-12-26
 */

import { useEffect, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { detectDefaultLocale } from './i18n.js';
import { createAuthActions } from './store/actions-auth.js';
import { createCollectionsActions } from './store/actions-collections.js';
import { createEndpointsActions } from './store/actions-endpoints.js';
import { createImportActions } from './store/actions-import.js';
import { createMockActions } from './store/actions-mock.js';
import { createRealtimeActions } from './store/actions-realtime.js';
import { createRequestsActions } from './store/actions-requests.js';
import { createSchemasActions } from './store/actions-schemas.js';
import { createUiActions } from './store/actions-ui.js';
import { createStoreHydration } from './store/hydration.js';
import { createDefaultEnvironment, createScratchTab } from './store/storage-helpers.js';
import type {
  ApiStudioStoreController,
  ApiStudioStoreState,
  StoreMutableRefs,
  StoreRuntime,
} from './store/types.js';

export type {
  ActiveBatchRunState,
  ActiveModalKind,
  ApiStudioStoreController,
  ApiStudioStoreState,
  EndpointSubView,
  GraphqlSchemaCacheEntry,
  ImportPreviewResult,
  RequestTabState,
  SchemaTabState,
  ScopeDefaultsTarget,
  SseDraftConfig,
} from './store/types.js';

export function createApiStudioStore(sdk: AtelierHostSDK): ApiStudioStoreController {
  const initialTab = createScratchTab();
  let state: ApiStudioStoreState = {
    projectId: sdk.context.getActiveProjectId(),
    loading: false,
    error: null,
    locale: detectDefaultLocale(),
    sidebarCollapsed: false,
    sidebarMode: 'collections',
    viewMode: 'debug',
    tryItDrawerOpen: true,
    splitDirection: 'vertical',
    splitRatio: 0.5,
    activeModal: null,
    exportCollectionId: null,
    scopeDefaultsTarget: null,
    datasetRunTarget: null,
    collections: [],
    activeCollectionId: null,
    collectionEndpointCounts: {},
    schemasByCollection: {},
    schemaMapByCollection: {},
    schemaTabs: [],
    activeSchemaTabId: null,
    storageMode: 'memory',
    environments: [createDefaultEnvironment()],
    activeEnvId: 'env-local',
    history: [],
    cookies: [],
    apifox: {
      baseUrl: 'https://api.apifox.com',
      projectId: '',
      locale: 'zh-CN',
      hasToken: false,
    },
    mock: {
      running: false,
      port: null,
      baseUrl: null,
      routeCount: 0,
      startedAt: null,
      lastRequestAt: null,
      requestCount: 0,
    },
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
    cliTools: [],
    tabs: [initialTab],
    activeTabId: initialTab.tabId,
    batchRun: null,
  };

  const listeners = new Set<() => void>();
  const refs: StoreMutableRefs = {
    loadedProjectKey: null,
    hydrateSeq: 0,
    unsubWorkerEvents: null,
    activeStreamSub: null,
    mockKeepaliveTimer: null,
    disposed: false,
    workerStorageMode: 'memory',
    collectionsVersion: 0,
    loadedCollectionIndexIds: new Set<string>(),
    hydratedEndpointIds: new Set<string>(),
    inflightEndpointLoads: new Map(),
    loadedSchemaMapIds: new Set<string>(),
    inflightSchemaMaps: new Map(),
    lastPersistedChunks: new Map(),
  };

  function notify(): void {
    for (const fn of listeners) {
      fn();
    }
  }

  function syncMockKeepalive(): void {
    const needsKeepalive =
      state.mock.running ||
      state.ws.status === 'connected' ||
      state.ws.status === 'connecting' ||
      state.ws.status === 'reconnecting';
    if (needsKeepalive && !refs.mockKeepaliveTimer && !refs.disposed) {
      refs.mockKeepaliveTimer = setInterval(() => {
        if (state.mock.running) {
          void sdk.worker.call('mock.keepalive', {}).catch(() => {});
        }
        if (
          state.ws.status === 'connected' ||
          state.ws.status === 'connecting' ||
          state.ws.status === 'reconnecting'
        ) {
          void sdk.worker.call('ws.keepalive', {}).catch(() => {});
        }
      }, 240_000);
    } else if (!needsKeepalive && refs.mockKeepaliveTimer) {
      clearInterval(refs.mockKeepaliveTimer);
      refs.mockKeepaliveTimer = null;
    }
  }

  function setState(patch: Partial<ApiStudioStoreState>): void {
    state = { ...state, ...patch };
    syncMockKeepalive();
    notify();
  }

  const actionsRef: { current: ApiStudioStoreController['actions'] | null } = { current: null };

  const runtime: StoreRuntime = {
    sdk,
    getState: () => state,
    setState,
    refs,
    getActions: () => {
      if (!actionsRef.current) throw new Error('API Studio store actions not initialized');
      return actionsRef.current;
    },
  };

  const hydration = createStoreHydration(runtime);

  const actions: ApiStudioStoreController['actions'] = {
    ...createUiActions(runtime),
    ...createAuthActions(runtime, hydration),
    ...createEndpointsActions(runtime, hydration),
    ...createCollectionsActions(runtime, hydration),
    ...createSchemasActions(runtime, hydration),
    ...createRequestsActions(runtime, hydration),
    ...createImportActions(runtime, hydration),
    ...createMockActions(runtime),
    ...createRealtimeActions(runtime, hydration),
  };
  actionsRef.current = actions;

  function useStore(projectId: string | null): ApiStudioStoreState {
    const [, setTick] = useState(0);
    useEffect(() => {
      const listener = () => setTick((t) => t + 1);
      listeners.add(listener);
      void hydration.hydrateForProject(projectId);
      return () => {
        listeners.delete(listener);
      };
    }, [projectId]);
    return state;
  }

  return {
    getState: () => state,
    useStore,
    dispose() {
      refs.disposed = true;
      refs.activeStreamSub?.cancel();
      refs.activeStreamSub = null;
      refs.unsubWorkerEvents?.();
      refs.unsubWorkerEvents = null;
      if (refs.mockKeepaliveTimer) {
        clearInterval(refs.mockKeepaliveTimer);
        refs.mockKeepaliveTimer = null;
      }
      listeners.clear();
    },
    actions,
  };
}
