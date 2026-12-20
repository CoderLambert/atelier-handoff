/**
 * @file 管理 API Studio 前端响应式状态、多标签页、宿主 storage 持久化、Worker RPC/流式通信与 Mock 保活心跳。
 * @implementation 严格按 projectId 隔离存储非敏感集合/环境/历史数据，敏感 Secret 仅经 Worker 写入宿主 credentials 加密库；在内置 Mock 运行期间每 4 分钟发送保活 ping 防止 Worker 空闲回收。
 * @updated 2026-12-19T07:28:00-08:00
 */
import { useEffect, useState } from 'react';
import type {
  AtelierHostSDK,
  AtelierHostWorkerStreamSubscription,
} from '@atelier/plugin-sdk';
import {
  MAX_HISTORY_ENTRIES,
  MAX_SSE_AGGREGATED_CHARS,
  MAX_SSE_EVENTS,
  MAX_WS_MESSAGES,
  STORAGE_HISTORY_KEY,
  STORAGE_STATE_KEY,
  createEmptyDataModel,
  createEmptyEndpoint,
  type ApiCollection,
  type ApiDataModel,
  type ApiEndpoint,
  type ApiEndpointCase,
  type ApiEnvironment,
  type ApifoxConfig,
  type CollectionRunItemResult,
  type CollectionRunStreamChunk,
  type CollectionRunSummary,
  type TestDatasetRow,
  type CookieJarEntry,
  type HistoryEntry,
  type HttpResponseRecord,
  type KeyValueRow,
  type MockServerState,
  type PersistedPluginState,
  type WorkspaceCliTool,
  type CollectionIndexPayload,
  type CollectionSummary,
  type DataModelIndexItem,
  type EndpointIndexItem,
  type SchemaUsageRef,
  type WorkspaceBootstrapPayload,
  type WorkspaceSnapshot,
  type AuthConfig,
  type BodyConfig,
  type OAuth2AuthConfig,
  type SharedRequestDefaults,
  type HttpMethod,
  type SseEventPayload,
  type SseSessionState,
  type WsEventPayload,
  type WsFrameRecord,
  type WsHeartbeatConfig,
  type WsReconnectConfig,
  type WsSavedSession,
  type WsSessionState,
} from '../shared/types.js';
import { inferSchemaRootType, rewriteSchemaRefs } from '../shared/data-models.js';
import {
  STORAGE_CHUNK_MAX_BYTES,
  STORAGE_INLINE_THRESHOLD_BYTES,
  WORKER_SYNC_CHUNK_MAX_BYTES,
  WORKER_SYNC_INLINE_THRESHOLD_BYTES,
  buildCollectionChunkKey,
  splitStringForJsonStorage,
  utf8ByteLength,
  type CollectionChunkManifestEntry,
} from '../shared/storage-chunks.js';
import {
  createCaseFromEndpoint,
  deleteEndpointCase as removeCaseFromList,
  materializeEndpointForCase,
  upsertEndpointCase,
} from '../shared/cases.js';
import { sanitizeWsSessionForSave } from '../shared/exporters.js';
import { parseGraphqlIntrospection, type GraphqlSchemaModel } from '../shared/graphql.js';
import type { LoadTestSummary } from '../shared/load-test.js';
import type { CollectionMergeDiffSummary } from '../shared/importers.js';
import { detectDefaultLocale, type StudioLocale } from './i18n.js';

export interface ImportPreviewResult {
  kind: 'openapi' | 'postman';
  content: string;
  origin: string;
  finalUrl?: string;
  diff: CollectionMergeDiffSummary;
}

export type EndpointSubView = 'debug' | 'design' | 'doc' | 'mock';

export interface RequestTabState {
  tabId: string;
  collectionId: string | null;
  endpoint: ApiEndpoint;
  activeCaseId?: string | null;
  activeCaseName?: string | null;
  subView: EndpointSubView;
  dirty: boolean;
  sending: boolean;
  response: HttpResponseRecord | null;
}

export interface SchemaTabState {
  tabId: string;
  collectionId: string;
  model: ApiDataModel;
  dirty: boolean;
  saving?: boolean;
}

export interface ActiveBatchRunState {
  running: boolean;
  runId: string;
  collectionId: string;
  folderId: string | null;
  collectionName: string;
  folderName?: string | null;
  datasetName?: string;
  iterationCount?: number;
  total: number;
  items: CollectionRunItemResult[];
  summary: CollectionRunSummary | null;
  error?: string;
}

export type ActiveModalKind =
  | null
  | 'env'
  | 'import-curl'
  | 'import-spec'
  | 'import-hub'
  | 'export-collection'
  | 'mock'
  | 'ws'
  | 'sse'
  | 'cookies'
  | 'scope-defaults'
  | 'run-dataset'
  | 'load-test'
  | 'settings';

export interface ScopeDefaultsTarget {
  kind: 'collection' | 'folder';
  collectionId: string;
  folderId?: string;
}

export interface SseDraftConfig {
  method: HttpMethod;
  url: string;
  params?: KeyValueRow[];
  headers: KeyValueRow[];
  auth?: AuthConfig;
  body?: BodyConfig;
  nonce: number;
}

export interface GraphqlSchemaCacheEntry {
  schema: GraphqlSchemaModel;
  fetchedAt: string;
  sourceUrl: string;
  durationMs?: number;
}

export interface ApiStudioStoreState {
  projectId: string | null;
  loading: boolean;
  error: string | null;
  locale: StudioLocale;
  sidebarCollapsed: boolean;
  sidebarMode: 'collections' | 'schemas' | 'history';
  viewMode: 'doc' | 'debug';
  tryItDrawerOpen: boolean;
  splitDirection: 'vertical' | 'horizontal';
  splitRatio: number;
  activeModal: ActiveModalKind;
  exportCollectionId: string | null;
  scopeDefaultsTarget: ScopeDefaultsTarget | null;
  datasetRunTarget: { collectionId: string; folderId?: string | null; collectionName: string; folderName?: string | null } | null;
  collections: ApiCollection[];
  activeCollectionId: string | null;
  collectionEndpointCounts?: Record<string, number>;
  schemasByCollection: Record<string, DataModelIndexItem[]>;
  schemaMapByCollection: Record<string, Record<string, Record<string, unknown>>>;
  schemaTabs: SchemaTabState[];
  activeSchemaTabId: string | null;
  storageMode?: 'sqlite' | 'memory';
  environments: ApiEnvironment[];
  activeEnvId: string | null;
  history: HistoryEntry[];
  cookies: CookieJarEntry[];
  apifox: ApifoxConfig;
  mock: MockServerState;
  ws: WsSessionState;
  sse: SseSessionState;
  sseDraft: SseDraftConfig | null;
  graphqlSchemas: Record<string, GraphqlSchemaCacheEntry>;
  graphqlIntrospectingTabId: string | null;
  graphqlSchemaErrors: Record<string, string>;
  cliTools: WorkspaceCliTool[];
  tabs: RequestTabState[];
  activeTabId: string | null;
  batchRun: ActiveBatchRunState | null;
}

function scopeForProject(projectId: string | null): string {
  return projectId ? `project:${projectId}` : 'global';
}

function stripSecretsFromEnvs(envs: readonly ApiEnvironment[]): ApiEnvironment[] {
  return envs.map((env) => ({
    ...env,
    variables: env.variables.map((v) => ({
      ...v,
      value: v.secret ? '' : v.value,
    })),
  }));
}


function isTemplateExpression(value: string): boolean {
  return /\{\{[^{}]+\}\}/u.test(value);
}

function sanitizeCollectionsForStorage(collections: readonly ApiCollection[]): {
  safeCollections: ApiCollection[];
  extractedSecrets: Array<{ endpointId: string; value: string }>;
} {
  const extractedSecrets: Array<{ endpointId: string; value: string }> = [];
  const safeCollections = collections.map((col) => ({
    ...col,
    ...(Array.isArray(col.wsSessions)
      ? { wsSessions: col.wsSessions.map((wsItem) => sanitizeWsSessionForSave(wsItem)) }
      : {}),
    endpoints: col.endpoints.map((ep) => {
      if (ep.auth.type === 'bearer' && ep.auth.token && !isTemplateExpression(ep.auth.token)) {
        extractedSecrets.push({ endpointId: ep.id, value: ep.auth.token });
        return { ...ep, auth: { type: 'bearer' as const, token: '', hasStoredSecret: true } };
      }
      if (ep.auth.type === 'basic' && ep.auth.password && !isTemplateExpression(ep.auth.password)) {
        extractedSecrets.push({ endpointId: ep.id, value: ep.auth.password });
        return {
          ...ep,
          auth: { type: 'basic' as const, username: ep.auth.username, password: '', hasStoredSecret: true },
        };
      }
      if (ep.auth.type === 'apikey' && ep.auth.value && !isTemplateExpression(ep.auth.value)) {
        extractedSecrets.push({ endpointId: ep.id, value: ep.auth.value });
        return { ...ep, auth: { ...ep.auth, value: '', hasStoredSecret: true } };
      }
      if (ep.auth.type === 'oauth2' && ep.auth.clientSecret && !isTemplateExpression(ep.auth.clientSecret)) {
        extractedSecrets.push({ endpointId: ep.id, value: ep.auth.clientSecret });
        return { ...ep, auth: { ...ep.auth, clientSecret: '', hasStoredSecret: true } };
      }
      return ep;
    }),
  }));
  return { safeCollections, extractedSecrets };
}

function extractAuthSecret(auth?: AuthConfig): { safeAuth?: AuthConfig; secretValue?: string } {
  if (!auth) return { safeAuth: undefined };
  if (auth.type === 'bearer' && auth.token && !isTemplateExpression(auth.token)) {
    return { safeAuth: { type: 'bearer', token: '', hasStoredSecret: true }, secretValue: auth.token };
  }
  if (auth.type === 'basic' && auth.password && !isTemplateExpression(auth.password)) {
    return {
      safeAuth: { type: 'basic', username: auth.username, password: '', hasStoredSecret: true },
      secretValue: auth.password,
    };
  }
  if (auth.type === 'apikey' && auth.value && !isTemplateExpression(auth.value)) {
    return { safeAuth: { ...auth, value: '', hasStoredSecret: true }, secretValue: auth.value };
  }
  if (auth.type === 'oauth2' && auth.clientSecret && !isTemplateExpression(auth.clientSecret)) {
    return { safeAuth: { ...auth, clientSecret: '', hasStoredSecret: true }, secretValue: auth.clientSecret };
  }
  return { safeAuth: auth };
}

function createDefaultEnvironment(): ApiEnvironment {
  return {
    id: 'env-local',
    name: 'Local',
    baseUrl: 'http://127.0.0.1:3000',
    variables: [
      {
        id: 'var-base-url',
        key: 'baseUrl',
        value: 'http://127.0.0.1:3000',
        secret: false,
        enabled: true,
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

function createScratchTab(
  name = 'Scratch Request',
  subView: EndpointSubView = 'debug',
): RequestTabState {
  const ep = createEmptyEndpoint({ name, method: 'GET', url: '{{baseUrl}}/api/health' });
  return {
    tabId: `tab-${ep.id}`,
    collectionId: null,
    endpoint: ep,
    subView,
    dirty: false,
    sending: false,
    response: null,
  };
}

export interface ApiStudioStoreController {
  getState(): ApiStudioStoreState;
  useStore(projectId: string | null): ApiStudioStoreState;
  dispose(): void;
  actions: {
    setLocale(locale: StudioLocale): void;
    toggleSidebar(): void;
    setSidebarMode(mode: 'collections' | 'schemas' | 'history'): void;
    setViewMode(mode: 'doc' | 'debug'): void;
    setTabSubView(tabId: string, subView: EndpointSubView): void;
    toggleTryItDrawer(open?: boolean): void;
    toggleSplitDirection(): void;
    setSplitRatio(ratio: number): void;
    setActiveModal(modal: ActiveModalKind): void;
    openExportCollectionModal(collectionId: string): void;
    openScopeDefaultsModal(target: ScopeDefaultsTarget): void;
    openDatasetRunModal(target: { collectionId: string; folderId?: string | null; collectionName: string; folderName?: string | null }): void;
    saveScopeDefaults(target: ScopeDefaultsTarget, defaults: SharedRequestDefaults): Promise<void>;
    fetchOAuth2Token(
      scopeKind: 'endpoint' | 'folder' | 'collection',
      scopeId: string,
      config: OAuth2AuthConfig,
      grantType?: 'client_credentials' | 'refresh_token',
    ): Promise<{ ok: boolean; hasAccessToken: boolean; hasRefreshToken: boolean; hasStoredSecret: boolean; expiresAt?: string }>;
    startOAuth2Pkce(config: OAuth2AuthConfig): Promise<{
      sessionId: string;
      authorizeUrl: string;
      redirectUri: string;
      state: string;
      listeningLocalhost: boolean;
    }>;
    pollOAuth2Pkce(sessionId: string): Promise<{
      found: boolean;
      completed: boolean;
      receivedCode?: boolean;
      error?: string;
    }>;
    exchangeOAuth2Code(
      scopeKind: 'endpoint' | 'folder' | 'collection',
      scopeId: string,
      sessionId: string,
      config: OAuth2AuthConfig,
      codeOrUrl?: string,
    ): Promise<{ ok: boolean; hasAccessToken: boolean; hasRefreshToken: boolean; hasStoredSecret: boolean; expiresAt?: string }>;
    clearOAuth2Token(scopeKind: 'endpoint' | 'folder' | 'collection', scopeId: string): Promise<void>;
    setActiveEnv(envId: string | null): Promise<void>;
    openEndpointTab(collectionId: string, endpoint: ApiEndpoint): void;
    openEndpointCaseTab(collectionId: string, endpoint: ApiEndpoint, testCase: ApiEndpointCase): void;
    openScratchTab(prefill?: Partial<ApiEndpoint>): void;
    selectTab(tabId: string): void;
    closeTab(tabId: string): void;
    updateActiveEndpoint(updater: (ep: ApiEndpoint) => ApiEndpoint): void;
    saveActiveEndpoint(): Promise<void>;
    saveActiveAsCase(caseName: string): Promise<void>;
    deleteEndpointCase(collectionId: string, endpointId: string, caseId: string): Promise<void>;
    exitActiveCase(): void;
    upsertCookie(entry: Omit<CookieJarEntry, 'id' | 'updatedAt'> & { id?: string }): Promise<void>;
    deleteCookie(id: string): Promise<void>;
    clearCookies(domain?: string): Promise<void>;
    selectCollection(collectionId: string | null): void;
    createNewCollection(name: string): Promise<void>;
    deleteCollection(collectionId: string): Promise<void>;
    createNewFolder(collectionId: string, name: string): Promise<void>;
    createNewEndpointInCollection(
      collectionId: string,
      folderId?: string | null,
      preset?: Partial<ApiEndpoint>,
    ): Promise<void>;
    deleteEndpoint(collectionId: string, endpointId: string): Promise<void>;
    openSchemaTab(collectionId: string, schemaId: string): Promise<void>;
    jumpToSchemaByName(collectionId: string, schemaName: string): Promise<void>;
    createNewSchema(
      collectionId: string,
      name: string,
      folderPath?: string,
      initialSchema?: Record<string, unknown>,
    ): Promise<ApiDataModel | null>;
    updateActiveSchema(updater: (model: ApiDataModel) => ApiDataModel): void;
    saveActiveSchema(): Promise<void>;
    deleteSchema(collectionId: string, schemaId: string): Promise<void>;
    duplicateSchema(collectionId: string, schemaId: string): Promise<void>;
    loadSchemaUsages(collectionId: string, schemaName: string): Promise<SchemaUsageRef[]>;
    selectSchemaTab(tabId: string): void;
    closeSchemaTab(tabId: string): void;
    sendActiveRequest(): Promise<void>;
    runLoadTest(config: { totalRequests: number; concurrency: number; timeoutMs?: number }): Promise<LoadTestSummary>;
    cancelLoadTest(): Promise<void>;
    importRawText(
      content: string,
      origin?: string,
      selectedKeys?: string[],
    ): Promise<{ message: string }>;
    previewImportRawText(content: string, origin?: string): Promise<ImportPreviewResult>;
    previewImportFromUrl(url: string): Promise<ImportPreviewResult>;
    importFromUrl(url: string): Promise<{ message: string }>;
    importHubOfficialSpec(
      templateId: string,
      options?: { forceRefresh?: boolean },
    ): Promise<{ message: string; cached: boolean; endpointCount: number; folderCount: number }>;
    scanWorkspace(): Promise<{ message: string }>;
    saveEnvironments(envs: ApiEnvironment[], activeId: string | null): Promise<void>;
    setEnvSecret(envId: string, key: string, value: string): Promise<void>;
    deleteEnvSecret(envId: string, key: string): Promise<void>;
    saveApifoxConfig(cfg: {
      baseUrl: string;
      projectId: string;
      branchId?: string;
      folderId?: string;
      locale?: string;
      token?: string;
    }): Promise<void>;
    syncApifox(): Promise<{ message: string }>;
    runCollectionStream(collectionId: string, folderId?: string | null, endpointIds?: string[], datasetOptions?: { datasetRows?: TestDatasetRow[]; datasetName?: string }): Promise<void>;
    cancelCollectionRun(): void;
    clearBatchRun(): void;
    startMockServer(port?: number): Promise<void>;
    stopMockServer(): Promise<void>;
    applyMockBaseUrlToActiveEnv(): Promise<void>;
    wsConnect(opts: {
      url: string;
      headers?: KeyValueRow[];
      protocols?: string[];
      heartbeat?: WsHeartbeatConfig;
      reconnect?: WsReconnectConfig;
    }): Promise<WsSessionState>;
    wsSend(payload: string): Promise<{ ok: boolean; frame?: WsFrameRecord; error?: string }>;
    wsDisconnect(): Promise<WsSessionState>;
    wsClear(): Promise<WsSessionState>;
    saveWsSession(
      collectionId: string | null,
      session: Omit<WsSavedSession, 'id' | 'updatedAt'> & { id?: string },
    ): Promise<{ collectionId: string; session: WsSavedSession }>;
    deleteWsSession(collectionId: string, sessionId: string): Promise<void>;
    openSseFromEndpoint(ep: ApiEndpoint): void;
    sseConnect(opts: {
      method?: HttpMethod;
      url: string;
      params?: KeyValueRow[];
      headers?: KeyValueRow[];
      auth?: AuthConfig;
      body?: BodyConfig;
    }): Promise<SseSessionState>;
    sseStop(): Promise<SseSessionState>;
    sseClear(): Promise<SseSessionState>;
    introspectActiveGraphql(): Promise<{ ok: boolean; error?: string }>;
    loadGraphqlSchemaFromText(raw: string, sourceLabel?: string): { ok: boolean; error?: string };
    clearActiveGraphqlSchema(): void;
    clearHistory(): Promise<void>;
    hydrateProject(projectId: string | null): Promise<void>;
  };
}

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
  let loadedProjectKey: string | null = null;
  let hydrateSeq = 0;
  let unsubWorkerEvents: (() => void) | null = null;
  let activeStreamSub: AtelierHostWorkerStreamSubscription | null = null;
  let mockKeepaliveTimer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;

  function notify(): void {
    for (const fn of listeners) {
      fn();
    }
  }

  function setState(patch: Partial<ApiStudioStoreState>): void {
    state = { ...state, ...patch };
    syncMockKeepalive();
    notify();
  }

  function syncMockKeepalive(): void {
    const needsKeepalive =
      state.mock.running ||
      state.ws.status === 'connected' ||
      state.ws.status === 'connecting' ||
      state.ws.status === 'reconnecting';
    if (needsKeepalive && !mockKeepaliveTimer && !disposed) {
      mockKeepaliveTimer = setInterval(() => {
        if (disposed) return;
        if (state.mock.running) {
          void sdk.worker
            .call<MockServerState>('mock.keepalive', {}, { projectId: state.projectId })
            .then((mock) => {
              if (mock && typeof mock.running === 'boolean') {
                setState({ mock });
              }
            })
            .catch(() => undefined);
        } else if (
          state.ws.status === 'connected' ||
          state.ws.status === 'connecting' ||
          state.ws.status === 'reconnecting'
        ) {
          void sdk.worker
            .call<WsSessionState>('ws.keepalive', {}, { projectId: state.projectId })
            .catch(() => undefined);
        }
      }, 4 * 60 * 1000);
    } else if (!needsKeepalive && mockKeepaliveTimer) {
      clearInterval(mockKeepaliveTimer);
      mockKeepaliveTimer = null;
    }
  }

  const lastPersistedChunks = new Map<string, { json: string; chunkCount: number }>();

  let workerStorageMode: 'sqlite' | 'memory' = 'memory';
  const loadedCollectionIndexIds = new Set<string>();
  const hydratedEndpointIds = new Set<string>();
  const inflightEndpointLoads = new Map<string, Promise<ApiEndpoint | null>>();

  function indexItemToStubEndpoint(item: EndpointIndexItem): ApiEndpoint {
    return createEmptyEndpoint({
      id: item.id,
      folderId: item.folderId ?? null,
      name: item.name,
      method: item.method,
      url: item.url,
      description: item.description,
      ...(item.tags && item.tags.length > 0 ? { docMeta: { tags: item.tags } } : {}),
      ...(item.cases && item.cases.length > 0
        ? {
            cases: item.cases.map((c) => ({
              id: c.id,
              name: c.name,
              params: [],
              headers: [],
              body: { mode: 'none' as const, content: '' },
              assertions: [],
              updatedAt: item.updatedAt,
            })),
          }
        : {}),
      updatedAt: item.updatedAt,
    });
  }

  function summaryToCollection(
    summary: CollectionSummary,
    indexPayload?: CollectionIndexPayload | null,
  ): ApiCollection {
    const endpoints =
      indexPayload && indexPayload.collection.id === summary.id
        ? indexPayload.endpoints.map(indexItemToStubEndpoint)
        : [];
    return {
      id: summary.id,
      name: summary.name,
      ...(summary.version ? { version: summary.version } : {}),
      ...(summary.description ? { description: summary.description } : {}),
      ...(summary.servers ? { servers: summary.servers } : {}),
      ...(summary.defaults ? { defaults: summary.defaults } : {}),
      folders: summary.folders,
      endpoints,
      ...(summary.wsSessions ? { wsSessions: summary.wsSessions } : {}),
      ...(summary.source ? { source: summary.source } : {}),
      updatedAt: summary.updatedAt,
    };
  }

  function applyBootstrap(bootstrap: WorkspaceBootstrapPayload): void {
    workerStorageMode = bootstrap.storageMode;
    loadedCollectionIndexIds.clear();
    hydratedEndpointIds.clear();
    loadedSchemaMapIds.clear();
    const counts: Record<string, number> = {};
    const projectedCollections = bootstrap.collections.map((summary) => {
      counts[summary.id] = summary.endpointCount;
      const matchesActive =
        bootstrap.activeCollectionIndex &&
        bootstrap.activeCollectionIndex.collection.id === summary.id;
      if (matchesActive) {
        loadedCollectionIndexIds.add(summary.id);
      }
      return summaryToCollection(summary, matchesActive ? bootstrap.activeCollectionIndex : null);
    });
    const envs =
      bootstrap.environments.length > 0 ? bootstrap.environments : [createDefaultEnvironment()];
    collectionsVersion += 1;
    setState({
      storageMode: bootstrap.storageMode,
      collections: projectedCollections,
      collectionEndpointCounts: counts,
      schemasByCollection: bootstrap.activeCollectionIndex?.collection.id
        ? { [bootstrap.activeCollectionIndex.collection.id]: bootstrap.activeCollectionIndex.schemas ?? [] }
        : {},
      schemaMapByCollection: {},
      schemaTabs: [],
      activeSchemaTabId: null,
      activeCollectionId: bootstrap.activeCollectionId ?? projectedCollections[0]?.id ?? null,
      environments: envs,
      activeEnvId: bootstrap.activeEnvironmentId ?? envs[0]?.id ?? null,
      cookies: bootstrap.cookieJar ?? [],
      apifox: bootstrap.apifoxConfig ?? state.apifox,
      history: bootstrap.history ?? [],
      mock: bootstrap.mock ?? state.mock,
    });
    const initColId = bootstrap.activeCollectionId ?? projectedCollections[0]?.id ?? null;
    if (initColId) void ensureSchemaMapLoaded(initColId);
  }

  async function ensureEndpointHydrated(collectionId: string, endpointId: string): Promise<ApiEndpoint | null> {
    if (workerStorageMode !== 'sqlite' || hydratedEndpointIds.has(endpointId)) {
      return (
        state.collections
          .find((c) => c.id === collectionId)
          ?.endpoints.find((e) => e.id === endpointId) ?? null
      );
    }
    const existingPromise = inflightEndpointLoads.get(endpointId);
    if (existingPromise) return existingPromise;

    const loadPromise = sdk.worker
      .call<{ collectionId: string; collectionName: string; endpoint: ApiEndpoint }>(
        'endpoints.get',
        { endpointId },
        { projectId: state.projectId },
      )
      .then((res) => {
        if (!res?.endpoint) return null;
        hydratedEndpointIds.add(endpointId);
        const fullEp = res.endpoint;
        const nextCollections = state.collections.map((c) =>
          c.id === collectionId
            ? {
                ...c,
                endpoints: c.endpoints.map((e) => (e.id === endpointId ? fullEp : e)),
              }
            : c,
        );
        const nextTabs = state.tabs.map((t) => {
          if (t.endpoint.id !== endpointId || t.dirty) return t;
          if (t.activeCaseId) {
            const matchedCase = fullEp.cases?.find((c) => c.id === t.activeCaseId);
            return matchedCase
              ? { ...t, endpoint: materializeEndpointForCase(structuredClone(fullEp), matchedCase) }
              : t;
          }
          return { ...t, endpoint: structuredClone(fullEp) };
        });
        setState({ collections: nextCollections, tabs: nextTabs });
        return fullEp;
      })
      .catch(() => null)
      .finally(() => {
        inflightEndpointLoads.delete(endpointId);
      });
    inflightEndpointLoads.set(endpointId, loadPromise);
    return loadPromise;
  }

  async function ensureCollectionIndexLoaded(collectionId: string): Promise<void> {
    if (workerStorageMode !== 'sqlite' || loadedCollectionIndexIds.has(collectionId)) return;
    try {
      const payload = await sdk.worker.call<CollectionIndexPayload>(
        'collections.getIndex',
        { collectionId },
        { projectId: state.projectId },
      );
      if (!payload?.collection) return;
      loadedCollectionIndexIds.add(collectionId);
      const nextCols = state.collections.map((c) =>
        c.id === collectionId ? summaryToCollection(payload.collection, payload) : c,
      );
      collectionsVersion += 1;
      setState({
        collections: nextCols,
        collectionEndpointCounts: {
          ...state.collectionEndpointCounts,
          [collectionId]: payload.collection.endpointCount,
        },
        schemasByCollection: {
          ...state.schemasByCollection,
          [collectionId]: payload.schemas ?? [],
        },
      });
      void ensureSchemaMapLoaded(collectionId);
    } catch {
      /* Ignore transient fetch failure when switching collections */
    }
  }



  const loadedSchemaMapIds = new Set<string>();
  const inflightSchemaMaps = new Map<string, Promise<Record<string, Record<string, unknown>>>>();

  async function ensureSchemaMapLoaded(
    collectionId: string | null | undefined,
    force = false,
  ): Promise<Record<string, Record<string, unknown>>> {
    if (!collectionId || workerStorageMode !== 'sqlite') {
      const memCol = state.collections.find((c) => c.id === collectionId);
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
    if (!force && loadedSchemaMapIds.has(collectionId)) {
      return state.schemaMapByCollection[collectionId] ?? {};
    }
    const existing = inflightSchemaMaps.get(collectionId);
    if (!force && existing) return existing;
    const reqProject = state.projectId;
    const promise = sdk.worker
      .call<{ schemas?: Record<string, Record<string, unknown>> }>(
        'schemas.getMap',
        { collectionId },
        { projectId: reqProject },
      )
      .then((res) => {
        const map = res?.schemas ?? {};
        if (state.projectId !== reqProject) return map;
        loadedSchemaMapIds.add(collectionId);
        setState({
          schemaMapByCollection: {
            ...state.schemaMapByCollection,
            [collectionId]: map,
          },
        });
        return map;
      })
      .catch(() => state.schemaMapByCollection[collectionId] ?? {})
      .finally(() => {
        inflightSchemaMaps.delete(collectionId);
      });
    inflightSchemaMaps.set(collectionId, promise);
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
      return await sdk.worker.call<WorkspaceSnapshot>(
        'state.sync',
        syncPayload,
        { projectId: targetProjectId },
      );
    }
    const chunks = splitStringForJsonStorage(colsJson, WORKER_SYNC_CHUNK_MAX_BYTES);
    const syncId = `sync-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    for (let i = 0; i < chunks.length; i += 1) {
      await sdk.worker.call(
        'state.syncChunk',
        { syncId, index: i, total: chunks.length, data: chunks[i] },
        { projectId: targetProjectId },
      );
    }
    const { collections: _omitted, ...rest } = syncPayload;
    return await sdk.worker.call<WorkspaceSnapshot>(
      'state.sync',
      { syncId, ...rest },
      { projectId: targetProjectId },
    );
  }

  async function persistState(next?: Partial<PersistedPluginState>, nextHistory?: HistoryEntry[]): Promise<void> {
    if (workerStorageMode === 'sqlite') {
      // Worker SQLite is the single source of truth; skip writing collections to 256KB KV.
      return;
    }
    const scope = scopeForProject(state.projectId);
    const { safeCollections, extractedSecrets } = sanitizeCollectionsForStorage(
      next?.collections ?? state.collections,
    );
    const failedSecretEndpoints = new Set<string>();
    for (const item of extractedSecrets) {
      try {
        await sdk.worker.call(
          'secrets.setEndpointAuth',
          { endpointId: item.endpointId, value: item.value },
          { projectId: state.projectId },
        );
      } catch (err) {
        failedSecretEndpoints.add(item.endpointId);
        const msg = err instanceof Error ? err.message : String(err);
        sdk.ui.toast({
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
    const safeEnvs = stripSecretsFromEnvs(next?.environments ?? state.environments);
    const activeEnvIdVal = next?.activeEnvId !== undefined ? next.activeEnvId : state.activeEnvId;
    const apifoxVal = next?.apifox ?? state.apifox;
    const cookiesVal = next?.cookies ?? state.cookies;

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
        await sdk.storage.put(STORAGE_STATE_KEY, payload, scope);
        // Clean up any previously chunked collections that were removed or shrank back inline
        if (lastPersistedChunks.size > 0 && typeof sdk.storage.delete === 'function') {
          const deletions: Promise<unknown>[] = [];
          for (const [oldColId, meta] of lastPersistedChunks.entries()) {
            for (let i = 0; i < meta.chunkCount; i += 1) {
              deletions.push(sdk.storage.delete(buildCollectionChunkKey(oldColId, i), scope).catch(() => undefined));
            }
          }
          await Promise.all(deletions);
          lastPersistedChunks.clear();
        }
      } else {
        const manifest: CollectionChunkManifestEntry[] = [];
        const activeColIds = new Set<string>();
        const staleKeysToDelete: string[] = [];

        for (const col of finalCollections) {
          activeColIds.add(col.id);
          const colJson = JSON.stringify(col);
          const prev = lastPersistedChunks.get(col.id);
          if (prev && prev.json === colJson) {
            manifest.push({ id: col.id, chunkCount: prev.chunkCount });
            continue;
          }
          const chunks = splitStringForJsonStorage(colJson, STORAGE_CHUNK_MAX_BYTES);
          for (let i = 0; i < chunks.length; i += 6) {
            const batch = chunks.slice(i, i + 6);
            await Promise.all(
              batch.map((chunk, offset) =>
                sdk.storage.put(buildCollectionChunkKey(col.id, i + offset), chunk, scope),
              ),
            );
          }
          if (prev && prev.chunkCount > chunks.length) {
            for (let i = chunks.length; i < prev.chunkCount; i += 1) {
              staleKeysToDelete.push(buildCollectionChunkKey(col.id, i));
            }
          }
          lastPersistedChunks.set(col.id, { json: colJson, chunkCount: chunks.length });
          manifest.push({ id: col.id, chunkCount: chunks.length });
        }

        for (const [oldColId, prev] of Array.from(lastPersistedChunks.entries())) {
          if (!activeColIds.has(oldColId)) {
            for (let i = 0; i < prev.chunkCount; i += 1) {
              staleKeysToDelete.push(buildCollectionChunkKey(oldColId, i));
            }
            lastPersistedChunks.delete(oldColId);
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
        await sdk.storage.put(STORAGE_STATE_KEY, payload, scope);

        if (staleKeysToDelete.length > 0 && typeof sdk.storage.delete === 'function') {
          for (let i = 0; i < staleKeysToDelete.length; i += 6) {
            await Promise.all(
              staleKeysToDelete
                .slice(i, i + 6)
                .map((k) => sdk.storage.delete(k, scope).catch(() => undefined)),
            );
          }
        }
      }

      if (nextHistory) {
        await sdk.storage.put(STORAGE_HISTORY_KEY, nextHistory.slice(0, MAX_HISTORY_ENTRIES), scope);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sdk.ui.toast({
        message: `API Studio storage save failed: ${msg}`,
        tone: 'error',
      });
    }
  }

  let collectionsVersion = 0;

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
      (workerStorageMode === 'sqlite' && !Array.isArray(snapshot.collections));
    const nextCols = preserveCols ? state.collections : (snapshot.collections ?? []);
    const activeColStillExists =
      state.activeCollectionId !== null && nextCols.some((c) => c.id === state.activeCollectionId);
    setState({
      ...(preserveCols
        ? {}
        : {
            collections: nextCols,
            activeCollectionId: activeColStillExists
              ? state.activeCollectionId
              : (nextCols[0]?.id ?? null),
          }),
      environments: envs,
      activeEnvId: snapshot.activeEnvId ?? envs[0]?.id ?? null,
      history: snapshot.history ?? [],
      cookies: snapshot.cookies ?? state.cookies,
      apifox: snapshot.apifox ?? state.apifox,
      mock: snapshot.mock ?? state.mock,
      cliTools: snapshot.cliTools ?? state.cliTools,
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
        : (activeIndex?.collection.id ?? state.activeCollectionId ?? summaries[0]?.id ?? null);
    if (activeIndex?.collection.id) {
      loadedCollectionIndexIds.add(activeIndex.collection.id);
      for (const ep of activeIndex.endpoints) {
        hydratedEndpointIds.delete(ep.id);
      }
    }
    const counts: Record<string, number> = {};
    const projectedCols = summaries.map((summary) => {
      counts[summary.id] = summary.endpointCount;
      if (activeIndex && summary.id === activeIndex.collection.id) {
        return summaryToCollection(summary, activeIndex);
      }
      const existing = state.collections.find((c) => c.id === summary.id);
      return existing && loadedCollectionIndexIds.has(summary.id)
        ? existing
        : summaryToCollection(summary, null);
    });
    collectionsVersion += 1;
    const nextSchemasByCol = { ...state.schemasByCollection };
    if (activeIndex?.collection.id) {
      nextSchemasByCol[activeIndex.collection.id] = activeIndex.schemas ?? [];
    }
    setState({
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
    return sdk.worker
      .onEvent(
        (ev) => {
          if (disposed || seq !== hydrateSeq) return;
          if (ev.event === 'mock.status' && ev.payload && typeof ev.payload === 'object') {
            setState({ mock: ev.payload as MockServerState });
          } else if (ev.event === 'ws.event' && ev.payload && typeof ev.payload === 'object') {
            const wsEv = ev.payload as WsEventPayload;
            if (wsEv.type === 'state' && wsEv.state) {
              setState({ ws: wsEv.state });
            } else if (wsEv.type === 'frame' && wsEv.frame) {
              const exists = state.ws.messages.some((m) => m.id === wsEv.frame.id);
              if (!exists) {
                setState({
                  ws: {
                    ...state.ws,
                    messages: [...state.ws.messages, wsEv.frame].slice(-MAX_WS_MESSAGES),
                  },
                });
              }
            }
          } else if (ev.event === 'sse.event' && ev.payload && typeof ev.payload === 'object') {
            const sseEv = ev.payload as SseEventPayload;
            if (sseEv.type === 'state' && sseEv.state) {
              setState({ sse: sseEv.state });
            } else if (sseEv.type === 'event' && sseEv.event) {
              const exists = state.sse.events.some((m) => m.id === sseEv.event.id);
              if (!exists) {
                setState({
                  sse: {
                    ...state.sse,
                    ttftMs: sseEv.stats.ttftMs,
                    durationMs: sseEv.stats.durationMs,
                    totalBytes: sseEv.stats.totalBytes,
                    eventCount: sseEv.stats.eventCount,
                    droppedEvents: sseEv.stats.droppedEvents,
                    aggregatedText: sseEv.event.llmDelta
                      ? (state.sse.aggregatedText + sseEv.event.llmDelta).slice(0, MAX_SSE_AGGREGATED_CHARS)
                      : state.sse.aggregatedText,
                    aggregatedReasoning: sseEv.event.llmReasoningDelta
                      ? (state.sse.aggregatedReasoning + sseEv.event.llmReasoningDelta).slice(0, MAX_SSE_AGGREGATED_CHARS)
                      : state.sse.aggregatedReasoning,
                    ...(sseEv.stats.aggregatedTruncated ? { aggregatedTruncated: true } : {}),
                    events: [...state.sse.events, sseEv.event].slice(-MAX_SSE_EVENTS),
                  },
                });
              }
            }
          } else if (ev.event === 'state.updated') {
            if (workerStorageMode === 'sqlite') {
              void sdk.worker
                .call<WorkspaceBootstrapPayload>('workspace.bootstrap', {}, { projectId })
                .then((fresh) => {
                  if (!disposed && seq === hydrateSeq && fresh && fresh.storageMode === 'sqlite') {
                    applyBootstrap(fresh);
                  }
                })
                .catch(() => undefined);
            } else {
              void sdk.worker
                .call<WorkspaceSnapshot>('state.get', {}, { projectId })
                .then((fresh) => {
                  if (!disposed && seq === hydrateSeq) {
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
    if (loadedProjectKey === key) return;
    loadedProjectKey = key;
    const seq = ++hydrateSeq;

    activeStreamSub?.cancel();
    activeStreamSub = null;
    unsubWorkerEvents?.();
    unsubWorkerEvents = null;

    loadedSchemaMapIds.clear();
    inflightSchemaMaps.clear();
    const freshTab = createScratchTab();
    setState({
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
      const bootstrap = await sdk.worker
        .call<WorkspaceBootstrapPayload>('workspace.bootstrap', {}, { projectId })
        .catch(() => null);

      if (bootstrap && bootstrap.storageMode === 'sqlite') {
        let activeBootstrap = bootstrap;
        // One-time lossless migration from legacy KV (including chunked collections) into SQLite
        if (bootstrap.collections.length === 0 && !bootstrap.migratedFromKv) {
          const [legacyStateItem, legacyHistoryItem] = await Promise.all([
            sdk.storage.get(STORAGE_STATE_KEY, scope).catch(() => null),
            sdk.storage.get(STORAGE_HISTORY_KEY, scope).catch(() => null),
          ]);
          const legacyStored = (legacyStateItem?.value ?? null) as Partial<PersistedPluginState> | null;
          const legacyHistory = Array.isArray(legacyHistoryItem?.value)
            ? (legacyHistoryItem.value as HistoryEntry[]).slice(0, MAX_HISTORY_ENTRIES)
            : [];
          let legacyCols: ApiCollection[] = Array.isArray(legacyStored?.collections)
            ? legacyStored.collections
            : [];
          let anyChunkFailed = false;
          const migratedManifestEntries: Array<{ id: string; chunkCount: number }> = [];
          if (Array.isArray(legacyStored?.collectionManifest) && legacyStored.collectionManifest.length > 0) {
            const loaded: ApiCollection[] = [];
            for (const entry of legacyStored.collectionManifest) {
              if (!entry || typeof entry.id !== 'string' || typeof entry.chunkCount !== 'number' || entry.chunkCount < 1) {
                anyChunkFailed = true;
                continue;
              }
              const parts: string[] = [];
              let ok = true;
              for (let i = 0; i < entry.chunkCount; i += 6) {
                const count = Math.min(6, entry.chunkCount - i);
                const batch = await Promise.all(
                  Array.from({ length: count }, (_, offset) =>
                    sdk.storage.get(buildCollectionChunkKey(entry.id, i + offset), scope).catch(() => null),
                  ),
                );
                for (const item of batch) {
                  if (typeof item?.value !== 'string') { ok = false; break; }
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
                migrated = await sdk.worker.call<WorkspaceBootstrapPayload>(
                  'state.migrateFromKv',
                  migPayload,
                  { projectId },
                );
              } else {
                const syncId = `mig-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
                const chunks = splitStringForJsonStorage(migJson, WORKER_SYNC_CHUNK_MAX_BYTES);
                for (let i = 0; i < chunks.length; i += 1) {
                  await sdk.worker.call(
                    'state.syncChunk',
                    { syncId, index: i, total: chunks.length, data: chunks[i] },
                    { projectId },
                  );
                }
                migrated = await sdk.worker.call<WorkspaceBootstrapPayload>(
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
                  await sdk.storage.delete(buildCollectionChunkKey(entry.id, i), scope).catch(() => undefined);
                }
              }
              if (!anyChunkFailed) {
                await sdk.storage.delete(STORAGE_STATE_KEY, scope).catch(() => undefined);
              }
              await sdk.storage.delete(STORAGE_HISTORY_KEY, scope).catch(() => undefined);
            }
          }
        }

        if (disposed || seq !== hydrateSeq) return;
        applyBootstrap(activeBootstrap);
        void sdk.worker
          .call<WsSessionState>('ws.getState', {}, { projectId })
          .then((ws) => {
            if (!disposed && seq === hydrateSeq && ws && typeof ws.status === 'string') {
              setState({ ws });
            }
          })
          .catch(() => undefined);
        setState({ loading: false });

        unsubWorkerEvents = await registerWorkerEventListener(projectId, seq);
        return;
      }

      workerStorageMode = 'memory';
      const [storedStateItem, storedHistoryItem] = await Promise.all([
        sdk.storage.get(STORAGE_STATE_KEY, scope).catch(() => null),
        sdk.storage.get(STORAGE_HISTORY_KEY, scope).catch(() => null),
      ]);

      lastPersistedChunks.clear();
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
          if (!entry || typeof entry.id !== 'string' || typeof entry.chunkCount !== 'number' || entry.chunkCount < 1) {
            continue;
          }
          const parts: string[] = [];
          let ok = true;
          for (let i = 0; i < entry.chunkCount; i += 6) {
            const count = Math.min(6, entry.chunkCount - i);
            const batch = await Promise.all(
              Array.from({ length: count }, (_, offset) =>
                sdk.storage.get(buildCollectionChunkKey(entry.id, i + offset), scope).catch(() => null),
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
                lastPersistedChunks.set(parsedCol.id, { json: joined, chunkCount: entry.chunkCount });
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
          apifox: stored?.apifox ?? state.apifox,
        },
        projectId,
      );

      if (disposed || seq !== hydrateSeq) return;
      applySnapshot(snapshot);
      void sdk.worker
        .call<WsSessionState>('ws.getState', {}, { projectId })
        .then((ws) => {
          if (!disposed && seq === hydrateSeq && ws && typeof ws.status === 'string') {
            setState({ ws });
          }
        })
        .catch(() => undefined);
      setState({ loading: false });

      unsubWorkerEvents = await registerWorkerEventListener(projectId, seq);
    } catch (err) {
      if (disposed || seq !== hydrateSeq) return;
      setState({
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async function syncToWorker(
    nextCollections = state.collections,
    nextEnvs = state.environments,
    nextActiveEnvId = state.activeEnvId,
    nextHistory = state.history,
  ): Promise<void> {
    collectionsVersion += 1;
    if (workerStorageMode === 'sqlite') {
      await sdk.worker.call(
        'environments.save',
        {
          environments: stripSecretsFromEnvs(nextEnvs),
          activeEnvironmentId: nextActiveEnvId,
        },
        { projectId: state.projectId },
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
      state.projectId,
    );
    applySnapshot(snapshot);
  }

  const actions: ApiStudioStoreController['actions'] = {
    setLocale(locale) {
      setState({ locale });
    },
    toggleSidebar() {
      setState({ sidebarCollapsed: !state.sidebarCollapsed });
    },
    setSidebarMode(mode) {
      setState({ sidebarMode: mode });
    },
    setViewMode(mode) {
      const nextTabs = state.activeTabId
        ? state.tabs.map((tab) =>
            tab.tabId === state.activeTabId ? { ...tab, subView: mode } : tab,
          )
        : state.tabs;
      setState({ viewMode: mode, tabs: nextTabs });
    },
    setTabSubView(tabId, subView) {
      const nextTabs = state.tabs.map((tab) =>
        tab.tabId === tabId ? { ...tab, subView } : tab,
      );
      const nextViewMode =
        tabId === state.activeTabId && (subView === 'doc' || subView === 'debug')
          ? subView
          : state.viewMode;
      setState({ tabs: nextTabs, viewMode: nextViewMode });
    },
    toggleTryItDrawer(open) {
      setState({
        tryItDrawerOpen: typeof open === 'boolean' ? open : !state.tryItDrawerOpen,
      });
    },
    toggleSplitDirection() {
      setState({
        splitDirection: state.splitDirection === 'vertical' ? 'horizontal' : 'vertical',
      });
    },
    setSplitRatio(ratio) {
      const clamped = Math.max(0.2, Math.min(0.8, Number.isFinite(ratio) ? ratio : 0.5));
      setState({ splitRatio: clamped });
    },
    setActiveModal(modal) {
      setState({
        activeModal: modal,
        exportCollectionId: modal === 'export-collection' ? state.exportCollectionId : null,
      });
    },
    openExportCollectionModal(collectionId) {
      setState({ activeModal: 'export-collection', exportCollectionId: collectionId });
    },
    openScopeDefaultsModal(target) {
      setState({ activeModal: 'scope-defaults', scopeDefaultsTarget: target });
    },
    openDatasetRunModal(target) {
      setState({ activeModal: 'run-dataset', datasetRunTarget: target });
    },
    async saveScopeDefaults(target, defaults) {
      const scopeId = target.kind === 'folder' ? (target.folderId || '') : target.collectionId;
      if (!scopeId) return;
      const extractedScope = extractAuthSecret(defaults.auth);
      let safeAuth = extractedScope.safeAuth;
      if (extractedScope.secretValue) {
        try {
          await sdk.worker.call(
            'secrets.setScopedAuth',
            { scopeKind: target.kind, scopeId, value: extractedScope.secretValue },
            { projectId: state.projectId },
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          sdk.ui.toast({
            message: `API Studio secret save failed: ${msg}`,
            tone: 'error',
          });
          if (safeAuth && safeAuth.type !== 'none' && safeAuth.type !== 'inherit') {
            safeAuth = { ...safeAuth, hasStoredSecret: false };
          }
        }
      }
      const safeDefaults: SharedRequestDefaults = {
        ...(safeAuth ? { auth: safeAuth } : {}),
        ...(defaults.headers ? { headers: defaults.headers } : {}),
        ...(defaults.params ? { params: defaults.params } : {}),
        ...(defaults.cookies ? { cookies: defaults.cookies } : {}),
      };
      const now = new Date().toISOString();
      if (target.kind === 'collection') {
        const nextCollections = state.collections.map((c) =>
          c.id === target.collectionId ? { ...c, defaults: safeDefaults, updatedAt: now } : c,
        );
        if (workerStorageMode === 'sqlite') {
          await sdk.worker.call(
            'collections.updateMeta',
            { collectionId: target.collectionId, defaults: safeDefaults },
            { projectId: state.projectId },
          );
        } else {
          await syncToWorker(nextCollections);
        }
        setState({ collections: nextCollections, activeModal: null, scopeDefaultsTarget: null });
      } else {
        let updatedFolders: ApiCollection['folders'] | null = null;
        const nextCollections = state.collections.map((c) => {
          if (c.id !== target.collectionId) return c;
          updatedFolders = c.folders.map((f) =>
            f.id === target.folderId ? { ...f, defaults: safeDefaults } : f,
          );
          return { ...c, folders: updatedFolders, updatedAt: now };
        });
        if (workerStorageMode === 'sqlite' && updatedFolders) {
          await sdk.worker.call(
            'folders.upsert',
            { collectionId: target.collectionId, folders: updatedFolders },
            { projectId: state.projectId },
          );
        } else {
          await syncToWorker(nextCollections);
        }
        setState({ collections: nextCollections, activeModal: null, scopeDefaultsTarget: null });
      }
      sdk.ui.toast({
        message: state.locale === 'zh' ? '已保存默认继承配置' : 'Saved inherited defaults',
        tone: 'success',
        durationMs: 2000,
      });
    },
    async fetchOAuth2Token(scopeKind, scopeId, config, grantType = 'client_credentials') {
      const res = await sdk.worker.call<{
        ok: boolean;
        hasAccessToken: boolean;
        hasRefreshToken: boolean;
        hasStoredSecret: boolean;
        expiresAt?: string;
      }>(
        'oauth2.fetchToken',
        { scopeKind, scopeId, config, grantType, envId: state.activeEnvId },
        { projectId: state.projectId },
      );
      if (scopeKind === 'endpoint') {
        const nextTabs = state.tabs.map((t) =>
          t.endpoint.id === scopeId && t.endpoint.auth.type === 'oauth2'
            ? {
                ...t,
                endpoint: {
                  ...t.endpoint,
                  auth: {
                    ...t.endpoint.auth,
                    clientSecret: '',
                    hasStoredSecret: res.hasStoredSecret,
                    hasAccessToken: res.hasAccessToken,
                    hasRefreshToken: res.hasRefreshToken,
                    expiresAt: res.expiresAt,
                  },
                },
              }
            : t,
        );
        setState({ tabs: nextTabs });
      }
      return res;
    },
    async startOAuth2Pkce(config) {
      return await sdk.worker.call<{
        sessionId: string;
        authorizeUrl: string;
        redirectUri: string;
        state: string;
        listeningLocalhost: boolean;
      }>(
        'oauth2.startPkce',
        { config, envId: state.activeEnvId },
        { projectId: state.projectId },
      );
    },
    async pollOAuth2Pkce(sessionId) {
      return await sdk.worker.call<{
        found: boolean;
        completed: boolean;
        receivedCode?: boolean;
        error?: string;
      }>(
        'oauth2.pollPkce',
        { sessionId },
        { projectId: state.projectId },
      );
    },
    async exchangeOAuth2Code(scopeKind, scopeId, sessionId, config, codeOrUrl) {
      const res = await sdk.worker.call<{
        ok: boolean;
        hasAccessToken: boolean;
        hasRefreshToken: boolean;
        hasStoredSecret: boolean;
        expiresAt?: string;
      }>(
        'oauth2.exchangeCode',
        { scopeKind, scopeId, sessionId, config, codeOrUrl, envId: state.activeEnvId },
        { projectId: state.projectId },
      );
      if (scopeKind === 'endpoint') {
        const nextTabs = state.tabs.map((t) =>
          t.endpoint.id === scopeId && t.endpoint.auth.type === 'oauth2'
            ? {
                ...t,
                endpoint: {
                  ...t.endpoint,
                  auth: {
                    ...t.endpoint.auth,
                    clientSecret: '',
                    hasStoredSecret: res.hasStoredSecret,
                    hasAccessToken: res.hasAccessToken,
                    hasRefreshToken: res.hasRefreshToken,
                    expiresAt: res.expiresAt,
                  },
                },
              }
            : t,
        );
        setState({ tabs: nextTabs });
      }
      return res;
    },
    async clearOAuth2Token(scopeKind, scopeId) {
      await sdk.worker.call(
        'oauth2.clearToken',
        { scopeKind, scopeId },
        { projectId: state.projectId },
      );
      if (scopeKind === 'endpoint') {
        const nextTabs = state.tabs.map((t) =>
          t.endpoint.id === scopeId && t.endpoint.auth.type === 'oauth2'
            ? {
                ...t,
                endpoint: {
                  ...t.endpoint,
                  auth: {
                    ...t.endpoint.auth,
                    hasAccessToken: false,
                    hasRefreshToken: false,
                    expiresAt: undefined,
                  },
                },
              }
            : t,
        );
        setState({ tabs: nextTabs });
      }
    },
    async setActiveEnv(envId) {
      setState({ activeEnvId: envId });
      if (workerStorageMode === 'sqlite') {
        await sdk.worker.call(
          'environments.save',
          { activeEnvironmentId: envId },
          { projectId: state.projectId },
        );
      } else {
        await syncToWorker(state.collections, state.environments, envId);
      }
    },
    openEndpointTab(collectionId, endpoint) {
      const existing = state.tabs.find((t) => t.endpoint.id === endpoint.id && !t.activeCaseId);
      if (existing) {
        setState({ activeTabId: existing.tabId, activeSchemaTabId: null, batchRun: null });
        return;
      }
      const tab: RequestTabState = {
        tabId: `tab-${endpoint.id}`,
        collectionId,
        endpoint: structuredClone(endpoint),
        activeCaseId: null,
        activeCaseName: null,
        subView: state.viewMode,
        dirty: false,
        sending: false,
        response: null,
      };
      setState({
        tabs: [...state.tabs, tab],
        activeTabId: tab.tabId,
        activeSchemaTabId: null,
        batchRun: null,
      });
      void ensureEndpointHydrated(collectionId, endpoint.id);
    },
    openEndpointCaseTab(collectionId, endpoint, testCase) {
      const tabId = `tab-${endpoint.id}::case::${testCase.id}`;
      const existing = state.tabs.find((t) => t.tabId === tabId);
      if (existing) {
        setState({ activeTabId: existing.tabId, activeSchemaTabId: null, batchRun: null });
        return;
      }
      const materialized = materializeEndpointForCase(structuredClone(endpoint), testCase);
      const tab: RequestTabState = {
        tabId,
        collectionId,
        endpoint: materialized,
        activeCaseId: testCase.id,
        activeCaseName: testCase.name,
        subView: 'debug',
        dirty: false,
        sending: false,
        response: null,
      };
      setState({
        tabs: [...state.tabs, tab],
        activeTabId: tab.tabId,
        activeSchemaTabId: null,
        batchRun: null,
      });
      void ensureEndpointHydrated(collectionId, endpoint.id);
    },
    openScratchTab(prefill) {
      const ep = createEmptyEndpoint({
        name: prefill?.name ?? 'Scratch Request',
        method: prefill?.method ?? 'GET',
        url: prefill?.url ?? '{{baseUrl}}/',
        ...prefill,
      });
      const tab: RequestTabState = {
        tabId: `tab-${ep.id}`,
        collectionId: null,
        endpoint: ep,
        subView: 'debug',
        dirty: Boolean(prefill?.url),
        sending: false,
        response: null,
      };
      setState({
        tabs: [...state.tabs, tab],
        activeTabId: tab.tabId,
        activeSchemaTabId: null,
        batchRun: null,
      });
    },
    selectTab(tabId) {
      setState({ activeTabId: tabId, activeSchemaTabId: null, batchRun: null });
    },
    closeTab(tabId) {
      const idx = state.tabs.findIndex((t) => t.tabId === tabId);
      if (idx === -1) return;
      const nextSchemas = { ...state.graphqlSchemas };
      delete nextSchemas[tabId];
      const nextErrors = { ...state.graphqlSchemaErrors };
      delete nextErrors[tabId];
      const nextIntrospecting =
        state.graphqlIntrospectingTabId === tabId ? null : state.graphqlIntrospectingTabId;
      const nextTabs = state.tabs.filter((t) => t.tabId !== tabId);
      if (nextTabs.length === 0) {
        const scratch = createScratchTab();
        setState({
          tabs: [scratch],
          activeTabId: scratch.tabId,
          graphqlSchemas: nextSchemas,
          graphqlSchemaErrors: nextErrors,
          graphqlIntrospectingTabId: nextIntrospecting,
        });
        return;
      }
      const nextActive =
        state.activeTabId === tabId
          ? (nextTabs[Math.min(idx, nextTabs.length - 1)]?.tabId ?? nextTabs[0]!.tabId)
          : state.activeTabId;
      setState({
        tabs: nextTabs,
        activeTabId: nextActive,
        graphqlSchemas: nextSchemas,
        graphqlSchemaErrors: nextErrors,
        graphqlIntrospectingTabId: nextIntrospecting,
      });
    },
    updateActiveEndpoint(updater) {
      if (!state.activeTabId) return;
      const nextTabs = state.tabs.map((tab) =>
        tab.tabId === state.activeTabId
          ? { ...tab, endpoint: updater(tab.endpoint), dirty: true }
          : tab,
      );
      setState({ tabs: nextTabs });
    },
    async saveActiveEndpoint() {
      const initialTab = state.tabs.find((t) => t.tabId === state.activeTabId);
      if (!initialTab) return;
      if (
        workerStorageMode === 'sqlite' &&
        initialTab.collectionId &&
        !hydratedEndpointIds.has(initialTab.endpoint.id)
      ) {
        await ensureEndpointHydrated(initialTab.collectionId, initialTab.endpoint.id);
      }
      const tab = state.tabs.find((t) => t.tabId === initialTab.tabId) ?? initialTab;

      // If editing an active saved case, update only that case without mutating the base endpoint spec
      if (tab.activeCaseId && tab.collectionId) {
        const nextCase = createCaseFromEndpoint(
          tab.endpoint,
          tab.activeCaseName || 'Case',
          { id: tab.activeCaseId },
        );
        const nowIso = nextCase.updatedAt;
        let updatedBaseEp: ApiEndpoint | null = null;
        const nextCollections = state.collections.map((c) => {
          if (c.id !== tab.collectionId) return c;
          return {
            ...c,
            endpoints: c.endpoints.map((e) => {
              if (e.id !== tab.endpoint.id) return e;
              updatedBaseEp = {
                ...e,
                cases: upsertEndpointCase(e.cases, nextCase),
                updatedAt: nowIso,
              };
              return updatedBaseEp;
            }),
            updatedAt: nowIso,
          };
        });
        if (workerStorageMode === 'sqlite' && updatedBaseEp) {
          await sdk.worker.call(
            'endpoints.upsert',
            { collectionId: tab.collectionId, endpoint: updatedBaseEp },
            { projectId: state.projectId },
          );
        } else {
          await syncToWorker(nextCollections);
        }
        const nextTabs = state.tabs.map((t) =>
          t.tabId === tab.tabId ? { ...t, dirty: false } : t,
        );
        setState({ tabs: nextTabs, collections: nextCollections });
        sdk.ui.toast({
          message: `${state.locale === 'zh' ? '已更新用例' : 'Updated case'}: ${nextCase.name}`,
          tone: 'success',
          durationMs: 1800,
        });
        return;
      }

      const extractedEpAuth = extractAuthSecret(tab.endpoint.auth);
      let nextEpAuth = extractedEpAuth.safeAuth ?? tab.endpoint.auth;
      if (extractedEpAuth.secretValue) {
        try {
          await sdk.worker.call(
            'secrets.setEndpointAuth',
            { endpointId: tab.endpoint.id, value: extractedEpAuth.secretValue },
            { projectId: state.projectId },
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          sdk.ui.toast({
            message: `API Studio secret save failed: ${msg}`,
            tone: 'error',
          });
          if (nextEpAuth.type !== 'none' && nextEpAuth.type !== 'inherit') {
            nextEpAuth = { ...nextEpAuth, hasStoredSecret: false };
          }
        }
      }
      const updatedEp: ApiEndpoint = {
        ...tab.endpoint,
        auth: nextEpAuth,
        updatedAt: new Date().toISOString(),
      };

      let nextCollections = [...state.collections];
      let targetColId = tab.collectionId;
      let createdDefaultCol: ApiCollection | null = null;
      let isNewEndpoint = false;

      if (!targetColId) {
        if (nextCollections.length === 0) {
          const defaultCol: ApiCollection = {
            id: `col-default`,
            name: 'My APIs',
            folders: [],
            endpoints: [updatedEp],
            source: { kind: 'manual' },
            updatedAt: updatedEp.updatedAt,
          };
          createdDefaultCol = defaultCol;
          nextCollections = [defaultCol];
          targetColId = defaultCol.id;
          isNewEndpoint = true;
        } else {
          targetColId = nextCollections[0]!.id;
          isNewEndpoint = true;
          nextCollections = nextCollections.map((c) =>
            c.id === targetColId
              ? { ...c, endpoints: [...c.endpoints, updatedEp], updatedAt: updatedEp.updatedAt }
              : c,
          );
        }
      } else {
        nextCollections = nextCollections.map((c) => {
          if (c.id !== targetColId) return c;
          const exists = c.endpoints.some((e) => e.id === updatedEp.id);
          if (!exists) isNewEndpoint = true;
          return {
            ...c,
            endpoints: exists
              ? c.endpoints.map((e) => (e.id === updatedEp.id ? updatedEp : e))
              : [...c.endpoints, updatedEp],
            updatedAt: updatedEp.updatedAt,
          };
        });
      }

      if (workerStorageMode === 'sqlite' && targetColId) {
        if (createdDefaultCol) {
          await sdk.worker.call(
            'collections.upsert',
            { collection: createdDefaultCol },
            { projectId: state.projectId },
          );
          loadedCollectionIndexIds.add(createdDefaultCol.id);
        } else {
          await sdk.worker.call(
            'endpoints.upsert',
            { collectionId: targetColId, endpoint: updatedEp },
            { projectId: state.projectId },
          );
        }
        hydratedEndpointIds.add(updatedEp.id);
      } else {
        await syncToWorker(nextCollections);
      }
      const nextTabs = state.tabs.map((t) =>
        t.tabId === tab.tabId
          ? { ...t, collectionId: targetColId, endpoint: updatedEp, dirty: false }
          : t,
      );
      const nextCounts = { ...state.collectionEndpointCounts };
      if (targetColId && isNewEndpoint) {
        nextCounts[targetColId] = (nextCounts[targetColId] ?? 0) + 1;
      }
      setState({
        tabs: nextTabs,
        collections: nextCollections,
        collectionEndpointCounts: nextCounts,
        ...(createdDefaultCol ? { activeCollectionId: createdDefaultCol.id } : {}),
      });
      sdk.ui.toast({ message: `Saved ${updatedEp.name}`, tone: 'success', durationMs: 2000 });
    },
    async saveActiveAsCase(caseName) {
      const initialTab = state.tabs.find((t) => t.tabId === state.activeTabId);
      if (!initialTab) return;
      const cleanName = caseName.trim();
      if (!cleanName) return;

      if (
        workerStorageMode === 'sqlite' &&
        initialTab.collectionId &&
        !hydratedEndpointIds.has(initialTab.endpoint.id)
      ) {
        await ensureEndpointHydrated(initialTab.collectionId, initialTab.endpoint.id);
      }
      const tab = state.tabs.find((t) => t.tabId === initialTab.tabId) ?? initialTab;

      // Ensure endpoint exists in a collection first
      let nextCollections = [...state.collections];
      let targetColId = tab.collectionId;
      let createdDefaultCol: ApiCollection | null = null;
      let targetBaseEp: ApiEndpoint | null = null;
      let isNewEndpoint = false;
      const nowIso = new Date().toISOString();
      const newCase = createCaseFromEndpoint(tab.endpoint, cleanName, { nowIso });

      if (!targetColId) {
        const baseEp: ApiEndpoint = {
          ...tab.endpoint,
          cases: [newCase],
          updatedAt: nowIso,
        };
        targetBaseEp = baseEp;
        isNewEndpoint = true;
        if (nextCollections.length === 0) {
          const defaultCol: ApiCollection = {
            id: 'col-default',
            name: 'My APIs',
            folders: [],
            endpoints: [baseEp],
            source: { kind: 'manual' },
            updatedAt: nowIso,
          };
          createdDefaultCol = defaultCol;
          nextCollections = [defaultCol];
          targetColId = defaultCol.id;
        } else {
          targetColId = nextCollections[0]!.id;
          nextCollections = nextCollections.map((c) =>
            c.id === targetColId
              ? { ...c, endpoints: [...c.endpoints, baseEp], updatedAt: nowIso }
              : c,
          );
        }
      } else {
        nextCollections = nextCollections.map((c) => {
          if (c.id !== targetColId) return c;
          const exists = c.endpoints.some((e) => e.id === tab.endpoint.id);
          if (!exists) isNewEndpoint = true;
          return {
            ...c,
            endpoints: exists
              ? c.endpoints.map((e) => {
                  if (e.id !== tab.endpoint.id) return e;
                  targetBaseEp = {
                    ...e,
                    cases: upsertEndpointCase(e.cases, newCase),
                    updatedAt: nowIso,
                  };
                  return targetBaseEp;
                })
              : (() => {
                  targetBaseEp = { ...tab.endpoint, cases: [newCase], updatedAt: nowIso };
                  return [...c.endpoints, targetBaseEp];
                })(),
            updatedAt: nowIso,
          };
        });
      }

      const nextTabId = `tab-${tab.endpoint.id}::case::${newCase.id}`;
      const filteredTabs = state.tabs.filter((t) => t.tabId !== nextTabId || t.tabId === tab.tabId);
      const nextTabs = filteredTabs.map((t) =>
        t.tabId === tab.tabId
          ? {
              ...t,
              tabId: nextTabId,
              collectionId: targetColId,
              activeCaseId: newCase.id,
              activeCaseName: newCase.name,
              dirty: false,
            }
          : t,
      );
      const nextCounts = { ...state.collectionEndpointCounts };
      if (targetColId && isNewEndpoint) {
        nextCounts[targetColId] = (nextCounts[targetColId] ?? 0) + 1;
      }
      collectionsVersion += 1;
      setState({
        tabs: nextTabs,
        activeTabId: nextTabId,
        collections: nextCollections,
        collectionEndpointCounts: nextCounts,
        ...(createdDefaultCol ? { activeCollectionId: createdDefaultCol.id } : {}),
      });
      if (workerStorageMode === 'sqlite' && targetColId) {
        if (createdDefaultCol) {
          loadedCollectionIndexIds.add(createdDefaultCol.id);
          await sdk.worker.call(
            'collections.upsert',
            { collection: createdDefaultCol },
            { projectId: state.projectId },
          );
        } else if (targetBaseEp) {
          hydratedEndpointIds.add(targetBaseEp.id);
          await sdk.worker.call(
            'endpoints.upsert',
            { collectionId: targetColId, endpoint: targetBaseEp },
            { projectId: state.projectId },
          );
        }
      } else {
        await syncToWorker(nextCollections);
      }
      sdk.ui.toast({
        message: `${state.locale === 'zh' ? '已保存用例' : 'Saved test case'}: ${newCase.name}`,
        tone: 'success',
        durationMs: 2000,
      });
    },
    async deleteEndpointCase(collectionId, endpointId, caseId) {
      if (workerStorageMode === 'sqlite' && !hydratedEndpointIds.has(endpointId)) {
        await ensureEndpointHydrated(collectionId, endpointId);
      }
      const nowIso = new Date().toISOString();
      const nextCollections = state.collections.map((c) => {
        if (c.id !== collectionId) return c;
        return {
          ...c,
          endpoints: c.endpoints.map((e) =>
            e.id === endpointId
              ? { ...e, cases: removeCaseFromList(e.cases, caseId), updatedAt: nowIso }
              : e,
          ),
          updatedAt: nowIso,
        };
      });
      const baseEp = nextCollections
        .find((c) => c.id === collectionId)
        ?.endpoints.find((e) => e.id === endpointId);
      const baseTabId = `tab-${endpointId}`;
      const hasExistingBaseTab = state.tabs.some((t) => t.tabId === baseTabId && !t.activeCaseId);
      let nextActiveTabId = state.activeTabId;
      const nextTabs: typeof state.tabs = [];
      for (const t of state.tabs) {
        if (t.endpoint.id === endpointId && t.activeCaseId === caseId) {
          if (hasExistingBaseTab) {
            if (nextActiveTabId === t.tabId) nextActiveTabId = baseTabId;
            continue;
          }
          if (nextActiveTabId === t.tabId) nextActiveTabId = baseTabId;
          nextTabs.push({
            ...t,
            tabId: baseTabId,
            endpoint: baseEp ? structuredClone(baseEp) : t.endpoint,
            activeCaseId: null,
            activeCaseName: null,
            dirty: false,
          });
        } else {
          nextTabs.push(t);
        }
      }
      collectionsVersion += 1;
      setState({ collections: nextCollections, tabs: nextTabs, activeTabId: nextActiveTabId });
      if (workerStorageMode === 'sqlite' && baseEp) {
        await sdk.worker.call(
          'endpoints.upsert',
          { collectionId, endpoint: baseEp },
          { projectId: state.projectId },
        );
      } else {
        await syncToWorker(nextCollections);
      }
      sdk.ui.toast({
        message: state.locale === 'zh' ? '已删除用例' : 'Deleted test case',
        tone: 'info',
        durationMs: 1800,
      });
    },
    exitActiveCase() {
      const tab = state.tabs.find((t) => t.tabId === state.activeTabId);
      if (!tab || !tab.activeCaseId) return;
      const baseEp = state.collections
        .find((c) => c.id === tab.collectionId)
        ?.endpoints.find((e) => e.id === tab.endpoint.id);
      const baseTabId = `tab-${tab.endpoint.id}`;
      const hasExistingBaseTab = state.tabs.some(
        (t) => t.tabId === baseTabId && t.tabId !== tab.tabId && !t.activeCaseId,
      );
      const nextTabs = hasExistingBaseTab
        ? state.tabs.filter((t) => t.tabId !== tab.tabId)
        : state.tabs.map((t) =>
            t.tabId === tab.tabId
              ? {
                  ...t,
                  tabId: baseTabId,
                  endpoint: baseEp ? structuredClone(baseEp) : t.endpoint,
                  activeCaseId: null,
                  activeCaseName: null,
                  dirty: false,
                }
              : t,
          );
      setState({ tabs: nextTabs, activeTabId: baseTabId });
    },
    async upsertCookie(entry) {
      const snapshot = await sdk.worker.call<WorkspaceSnapshot>(
        'cookies.upsert',
        entry,
        { projectId: state.projectId },
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    async deleteCookie(id) {
      const snapshot = await sdk.worker.call<WorkspaceSnapshot>(
        'cookies.delete',
        { id },
        { projectId: state.projectId },
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    async clearCookies(domain) {
      const snapshot = await sdk.worker.call<WorkspaceSnapshot>(
        'cookies.clear',
        domain ? { domain } : {},
        { projectId: state.projectId },
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    selectCollection(collectionId) {
      if (collectionId === null) {
        setState({ activeCollectionId: null });
        if (workerStorageMode === 'sqlite') {
          void sdk.worker.call('collections.setActive', { collectionId: null }, { projectId: state.projectId }).catch(() => undefined);
        }
        return;
      }
      if (state.collections.some((c) => c.id === collectionId)) {
        setState({ activeCollectionId: collectionId });
        if (workerStorageMode === 'sqlite') {
          void sdk.worker.call('collections.setActive', { collectionId }, { projectId: state.projectId }).catch(() => undefined);
          void ensureCollectionIndexLoaded(collectionId);
        }
      }
    },
    async createNewCollection(name) {
      const trimmed = name.trim();
      if (!trimmed) return;
      const col: ApiCollection = {
        id: `col-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        folders: [],
        endpoints: [],
        source: { kind: 'manual' },
        updatedAt: new Date().toISOString(),
      };
      const next = [...state.collections, col];
      collectionsVersion += 1;
      loadedCollectionIndexIds.add(col.id);
      setState({
        collections: next,
        activeCollectionId: col.id,
        collectionEndpointCounts: { ...state.collectionEndpointCounts, [col.id]: 0 },
      });
      if (workerStorageMode === 'sqlite') {
        await sdk.worker.call('collections.upsert', { collection: col }, { projectId: state.projectId });
      } else {
        await syncToWorker(next);
      }
    },
    async deleteCollection(collectionId) {
      const target = state.collections.find((c) => c.id === collectionId);
      if (!target) return;
      const next = state.collections.filter((c) => c.id !== collectionId);
      const remainingTabs = state.tabs.filter((t) => t.collectionId !== collectionId);
      const nextTabs = remainingTabs.length > 0 ? remainingTabs : [createScratchTab()];
      const activeStillExists = nextTabs.some((t) => t.tabId === state.activeTabId);
      const nextActiveColId =
        state.activeCollectionId === collectionId
          ? (next[0]?.id ?? null)
          : state.activeCollectionId;
      collectionsVersion += 1;
      loadedCollectionIndexIds.delete(collectionId);
      loadedSchemaMapIds.delete(collectionId);
      inflightSchemaMaps.delete(collectionId);
      const nextCounts = { ...state.collectionEndpointCounts };
      delete nextCounts[collectionId];
      const nextSchemasByCol = { ...state.schemasByCollection };
      delete nextSchemasByCol[collectionId];
      const nextSchemaMapByCol = { ...state.schemaMapByCollection };
      delete nextSchemaMapByCol[collectionId];
      const nextSchemaTabs = state.schemaTabs.filter((st) => st.collectionId !== collectionId);
      const activeSchemaStillExists = nextSchemaTabs.some((st) => st.tabId === state.activeSchemaTabId);
      setState({
        collections: next,
        collectionEndpointCounts: nextCounts,
        activeCollectionId: nextActiveColId,
        tabs: nextTabs,
        activeTabId: activeStillExists ? state.activeTabId : nextTabs[0]!.tabId,
        schemaTabs: nextSchemaTabs,
        activeSchemaTabId: activeSchemaStillExists ? state.activeSchemaTabId : null,
        schemasByCollection: nextSchemasByCol,
        schemaMapByCollection: nextSchemaMapByCol,
        exportCollectionId: state.exportCollectionId === collectionId ? null : state.exportCollectionId,
      });
      if (workerStorageMode === 'sqlite') {
        await sdk.worker.call('collections.delete', { collectionId }, { projectId: state.projectId });
        if (nextActiveColId) void ensureCollectionIndexLoaded(nextActiveColId);
      } else {
        await syncToWorker(next);
      }
      sdk.ui.toast({
        message: `Deleted collection "${target.name}"`,
        tone: 'info',
        durationMs: 2200,
      });
    },
    async createNewFolder(collectionId, name) {
      const trimmed = name.trim();
      if (!trimmed) return;
      let updatedFolders: ApiCollection['folders'] | null = null;
      const next = state.collections.map((c) => {
        if (c.id !== collectionId) return c;
        updatedFolders = [
          ...c.folders,
          { id: `fld-${Date.now().toString(36)}`, name: trimmed, parentId: null },
        ];
        return { ...c, folders: updatedFolders };
      });
      setState({ collections: next });
      if (workerStorageMode === 'sqlite' && updatedFolders) {
        await sdk.worker.call(
          'folders.upsert',
          { collectionId, folders: updatedFolders },
          { projectId: state.projectId },
        );
      } else {
        await syncToWorker(next);
      }
    },
    async createNewEndpointInCollection(collectionId, folderId = null, preset) {
      const ep = createEmptyEndpoint({
        name: preset?.name ?? 'New Request',
        folderId,
        method: preset?.method ?? 'GET',
        url: preset?.url ?? '{{baseUrl}}/',
        ...preset,
      });
      const next = state.collections.map((c) =>
        c.id === collectionId
          ? { ...c, endpoints: [...c.endpoints, ep], updatedAt: ep.updatedAt }
          : c,
      );
      const nextCounts = {
        ...state.collectionEndpointCounts,
        [collectionId]: (state.collectionEndpointCounts?.[collectionId] ?? 0) + 1,
      };
      hydratedEndpointIds.add(ep.id);
      setState({ collections: next, collectionEndpointCounts: nextCounts });
      actions.openEndpointTab(collectionId, ep);
      if (workerStorageMode === 'sqlite') {
        await sdk.worker.call(
          'endpoints.upsert',
          { collectionId, endpoint: ep },
          { projectId: state.projectId },
        );
      } else {
        await syncToWorker(next);
      }
    },
    async deleteEndpoint(collectionId, endpointId) {
      const next = state.collections.map((c) =>
        c.id === collectionId
          ? { ...c, endpoints: c.endpoints.filter((e) => e.id !== endpointId) }
          : c,
      );
      const remainingTabs = state.tabs.filter((t) => t.endpoint.id !== endpointId);
      const nextTabs = remainingTabs.length > 0 ? remainingTabs : [createScratchTab()];
      const activeStillExists = nextTabs.some((t) => t.tabId === state.activeTabId);
      const nextCounts = {
        ...state.collectionEndpointCounts,
        [collectionId]: Math.max(0, (state.collectionEndpointCounts?.[collectionId] ?? 1) - 1),
      };
      hydratedEndpointIds.delete(endpointId);
      collectionsVersion += 1;
      setState({
        collections: next,
        collectionEndpointCounts: nextCounts,
        tabs: nextTabs,
        activeTabId: activeStillExists ? state.activeTabId : nextTabs[0]!.tabId,
      });
      if (workerStorageMode === 'sqlite') {
        await sdk.worker.call(
          'endpoints.delete',
          { collectionId, endpointId },
          { projectId: state.projectId },
        );
      } else {
        await syncToWorker(next);
      }
    },
    async openSchemaTab(collectionId, schemaId) {
      const tabId = `schema-tab-${schemaId}`;
      const existing = state.schemaTabs.find((st) => st.tabId === tabId);
      if (existing) {
        setState({ activeSchemaTabId: existing.tabId, batchRun: null });
        void ensureSchemaMapLoaded(collectionId);
        return;
      }
      try {
        const res = await sdk.worker.call<{
          collectionId: string;
          collectionName: string;
          schema: ApiDataModel;
        }>('schemas.get', { schemaId }, { projectId: state.projectId });
        if (!res?.schema) return;
        const tab: SchemaTabState = {
          tabId,
          collectionId: res.collectionId,
          model: structuredClone(res.schema),
          dirty: false,
        };
        setState({
          schemaTabs: [...state.schemaTabs.filter((st) => st.tabId !== tabId), tab],
          activeSchemaTabId: tabId,
          batchRun: null,
        });
        void ensureSchemaMapLoaded(res.collectionId);
      } catch (err) {
        sdk.ui.toast({ message: err instanceof Error ? err.message : 'Failed to open data model', tone: 'error' });
      }
    },
    async jumpToSchemaByName(collectionId, schemaName) {
      const targetColId = collectionId || state.activeCollectionId || state.collections[0]?.id;
      if (!targetColId || !schemaName.trim()) return;
      let list = state.schemasByCollection[targetColId];
      if (!list) {
        try {
          const res = await sdk.worker.call<{ schemas?: DataModelIndexItem[] }>(
            'schemas.list',
            { collectionId: targetColId },
            { projectId: state.projectId },
          );
          list = res?.schemas ?? [];
          setState({
            schemasByCollection: { ...state.schemasByCollection, [targetColId]: list },
          });
        } catch {
          list = [];
        }
      }
      const match = list.find((s) => s.name === schemaName);
      if (match) {
        await actions.openSchemaTab(targetColId, match.id);
      } else {
        sdk.ui.toast({ message: `Data model "${schemaName}" not found`, tone: 'warning' });
      }
    },
    async createNewSchema(collectionId, name, folderPath, initialSchema) {
      const cleanName = name.trim();
      if (!collectionId || !cleanName) return null;
      const model = createEmptyDataModel(collectionId, {
        name: cleanName,
        ...(folderPath?.trim() ? { folderPath: folderPath.trim() } : {}),
        ...(initialSchema ? { schema: initialSchema } : {}),
      });
      try {
        const res = await sdk.worker.call<{
          ok: boolean;
          index?: CollectionIndexPayload | null;
          schemaMap?: Record<string, Record<string, unknown>>;
        }>(
          'schemas.upsert',
          { collectionId, schema: model },
          { projectId: state.projectId },
        );
        const tabId = `schema-tab-${model.id}`;
        const tab: SchemaTabState = {
          tabId,
          collectionId,
          model: structuredClone(model),
          dirty: false,
        };
        setState({
          schemasByCollection: {
            ...state.schemasByCollection,
            [collectionId]: res?.index?.schemas ?? [
              ...(state.schemasByCollection[collectionId] ?? []),
              {
                id: model.id,
                collectionId,
                name: model.name,
                ...(model.folderPath ? { folderPath: model.folderPath } : {}),
                rootType: inferSchemaRootType(model.schema),
                updatedAt: model.updatedAt,
              },
            ],
          },
          schemaMapByCollection: res?.schemaMap
            ? { ...state.schemaMapByCollection, [collectionId]: res.schemaMap }
            : state.schemaMapByCollection,
          schemaTabs: [...state.schemaTabs, tab],
          activeSchemaTabId: tabId,
          batchRun: null,
        });
        loadedSchemaMapIds.add(collectionId);
        return model;
      } catch (err) {
        sdk.ui.toast({ message: err instanceof Error ? err.message : 'Failed to create data model', tone: 'error' });
        return null;
      }
    },
    updateActiveSchema(updater) {
      if (!state.activeSchemaTabId) return;
      const nextTabs = state.schemaTabs.map((tab) =>
        tab.tabId === state.activeSchemaTabId
          ? { ...tab, model: updater(tab.model), dirty: true }
          : tab,
      );
      setState({ schemaTabs: nextTabs });
    },
    async saveActiveSchema() {
      const tab = state.schemaTabs.find((st) => st.tabId === state.activeSchemaTabId);
      if (!tab) return;
      const updatedModel: ApiDataModel = {
        ...tab.model,
        name: tab.model.name.trim() || 'UntitledModel',
        updatedAt: new Date().toISOString(),
      };
      setState({
        schemaTabs: state.schemaTabs.map((st) =>
          st.tabId === tab.tabId ? { ...st, saving: true } : st,
        ),
      });
      try {
        const res = await sdk.worker.call<{
          ok: boolean;
          renamedFrom?: string;
          rewrittenEndpoints?: number;
          rewrittenSchemas?: number;
          index?: CollectionIndexPayload | null;
          schemaMap?: Record<string, Record<string, unknown>>;
        }>(
          'schemas.upsert',
          { collectionId: tab.collectionId, schema: updatedModel },
          { projectId: state.projectId },
        );
        const renamedFrom = res?.renamedFrom;
        const rewriteEp = (ep: ApiEndpoint): ApiEndpoint => {
          if (!renamedFrom) return ep;
          const rReq = ep.requestSchema ? rewriteSchemaRefs(ep.requestSchema, renamedFrom, updatedModel.name) : null;
          const rRes = ep.responseSchema ? rewriteSchemaRefs(ep.responseSchema, renamedFrom, updatedModel.name) : null;
          const rDoc = ep.docMeta ? rewriteSchemaRefs(ep.docMeta, renamedFrom, updatedModel.name) : null;
          if (!rReq?.changed && !rRes?.changed && !rDoc?.changed) return ep;
          return {
            ...ep,
            ...(rReq?.changed ? { requestSchema: rReq.value } : {}),
            ...(rRes?.changed ? { responseSchema: rRes.value } : {}),
            ...(rDoc?.changed ? { docMeta: rDoc.value } : {}),
          };
        };
        const nextSchemaTabs = state.schemaTabs.map((st) => {
          if (st.tabId === tab.tabId) {
            return { ...st, model: structuredClone(updatedModel), dirty: false, saving: false };
          }
          if (renamedFrom && st.collectionId === tab.collectionId) {
            const rw = rewriteSchemaRefs(st.model.schema, renamedFrom, updatedModel.name);
            if (rw.changed) {
              return { ...st, model: { ...st.model, schema: rw.value } };
            }
          }
          return st;
        });
        const nextTabs = renamedFrom
          ? state.tabs.map((t) =>
              t.collectionId === tab.collectionId ? { ...t, endpoint: rewriteEp(t.endpoint) } : t,
            )
          : state.tabs;
        const nextCols = renamedFrom
          ? state.collections.map((c) =>
              c.id === tab.collectionId
                ? { ...c, endpoints: c.endpoints.map(rewriteEp) }
                : c,
            )
          : state.collections;
        setState({
          schemaTabs: nextSchemaTabs,
          tabs: nextTabs,
          collections: nextCols,
          schemasByCollection: res?.index?.schemas
            ? { ...state.schemasByCollection, [tab.collectionId]: res.index.schemas }
            : state.schemasByCollection,
          schemaMapByCollection: res?.schemaMap
            ? { ...state.schemaMapByCollection, [tab.collectionId]: res.schemaMap }
            : state.schemaMapByCollection,
        });
        loadedSchemaMapIds.add(tab.collectionId);
        if (res?.renamedFrom && ((res.rewrittenEndpoints ?? 0) > 0 || (res.rewrittenSchemas ?? 0) > 0)) {
          hydratedEndpointIds.clear();
          sdk.ui.toast({
            message: `Saved "${updatedModel.name}" and updated ${(res.rewrittenEndpoints ?? 0) + (res.rewrittenSchemas ?? 0)} $ref(s)`,
            tone: 'success',
          });
        } else {
          sdk.ui.toast({ message: `Saved "${updatedModel.name}"`, tone: 'success', durationMs: 2000 });
        }
      } catch (err) {
        setState({
          schemaTabs: state.schemaTabs.map((st) =>
            st.tabId === tab.tabId ? { ...st, saving: false } : st,
          ),
        });
        sdk.ui.toast({ message: err instanceof Error ? err.message : 'Failed to save data model', tone: 'error' });
      }
    },
    async deleteSchema(collectionId, schemaId) {
      try {
        const res = await sdk.worker.call<{
          ok: boolean;
          index?: CollectionIndexPayload | null;
          schemaMap?: Record<string, Record<string, unknown>>;
        }>(
          'schemas.delete',
          { collectionId, schemaId },
          { projectId: state.projectId },
        );
        const targetTabId = `schema-tab-${schemaId}`;
        const nextSchemaTabs = state.schemaTabs.filter((st) => st.tabId !== targetTabId);
        const nextActiveSchemaTabId =
          state.activeSchemaTabId === targetTabId
            ? (nextSchemaTabs[nextSchemaTabs.length - 1]?.tabId ?? null)
            : state.activeSchemaTabId;
        setState({
          schemaTabs: nextSchemaTabs,
          activeSchemaTabId: nextActiveSchemaTabId,
          schemasByCollection: res?.index?.schemas
            ? { ...state.schemasByCollection, [collectionId]: res.index.schemas }
            : {
                ...state.schemasByCollection,
                [collectionId]: (state.schemasByCollection[collectionId] ?? []).filter(
                  (s) => s.id !== schemaId,
                ),
              },
          schemaMapByCollection: res?.schemaMap
            ? { ...state.schemaMapByCollection, [collectionId]: res.schemaMap }
            : state.schemaMapByCollection,
        });
        sdk.ui.toast({ message: 'Data model deleted', tone: 'info' });
      } catch (err) {
        sdk.ui.toast({ message: err instanceof Error ? err.message : 'Failed to delete data model', tone: 'error' });
      }
    },
    async duplicateSchema(collectionId, schemaId) {
      try {
        const res = await sdk.worker.call<{
          collectionId: string;
          schema: ApiDataModel;
        }>('schemas.get', { schemaId }, { projectId: state.projectId });
        if (!res?.schema) return;
        const existingNames = new Set(
          (state.schemasByCollection[collectionId] ?? []).map((s) => s.name),
        );
        let candidate = `${res.schema.name}Copy`;
        let counter = 2;
        while (existingNames.has(candidate)) {
          candidate = `${res.schema.name}Copy${counter++}`;
        }
        await actions.createNewSchema(
          collectionId,
          candidate,
          res.schema.folderPath,
          structuredClone(res.schema.schema),
        );
      } catch (err) {
        sdk.ui.toast({ message: err instanceof Error ? err.message : 'Failed to duplicate data model', tone: 'error' });
      }
    },
    async loadSchemaUsages(collectionId, schemaName) {
      try {
        const res = await sdk.worker.call<{ usages?: SchemaUsageRef[] }>(
          'schemas.usages',
          { collectionId, name: schemaName },
          { projectId: state.projectId },
        );
        return res?.usages ?? [];
      } catch {
        return [];
      }
    },
    selectSchemaTab(tabId) {
      setState({ activeSchemaTabId: tabId, batchRun: null });
    },
    closeSchemaTab(tabId) {
      const nextSchemaTabs = state.schemaTabs.filter((st) => st.tabId !== tabId);
      const nextActiveSchemaTabId =
        state.activeSchemaTabId === tabId
          ? (nextSchemaTabs[nextSchemaTabs.length - 1]?.tabId ?? null)
          : state.activeSchemaTabId;
      setState({ schemaTabs: nextSchemaTabs, activeSchemaTabId: nextActiveSchemaTabId });
    },
    async runLoadTest(config) {
      const tab = state.tabs.find((t) => t.tabId === state.activeTabId);
      if (!tab) throw new Error('No active endpoint tab.');
      return await sdk.worker.call<LoadTestSummary>('http.loadTest', {
        endpoint: tab.endpoint,
        collectionId: tab.collectionId,
        envId: state.activeEnvId,
        totalRequests: config.totalRequests,
        concurrency: config.concurrency,
        timeoutMs: config.timeoutMs,
      });
    },
    async cancelLoadTest() {
      try {
        await sdk.worker.call('http.loadTest.cancel', {});
      } catch {
        // Ignore cancel errors if worker already finished
      }
    },
    async sendActiveRequest() {
      const initialTab = state.tabs.find((t) => t.tabId === state.activeTabId);
      if (!initialTab || initialTab.sending) return;
      const tabId = initialTab.tabId;
      const startCollectionsVersion = collectionsVersion;

      setState({
        error: null,
        batchRun: null,
        tabs: state.tabs.map((t) => (t.tabId === tabId ? { ...t, sending: true } : t)),
      });

      try {
        if (
          workerStorageMode === 'sqlite' &&
          initialTab.collectionId &&
          !hydratedEndpointIds.has(initialTab.endpoint.id)
        ) {
          await ensureEndpointHydrated(initialTab.collectionId, initialTab.endpoint.id);
        }
        const tab = state.tabs.find((t) => t.tabId === tabId) ?? initialTab;
        const res = await sdk.worker.call<{
          response: HttpResponseRecord;
          historyEntry: HistoryEntry;
          extractedNonSecrets: Array<{ key: string; value: string }>;
          extractedSecrets: string[];
          snapshot: WorkspaceSnapshot;
        }>(
          'http.send',
          {
            endpoint: tab.endpoint,
            envId: state.activeEnvId,
          },
          { projectId: state.projectId },
        );

        const collectionsChanged = collectionsVersion !== startCollectionsVersion;
        applySnapshot(res.snapshot, { preserveCollections: collectionsChanged });
        setState({
          tabs: state.tabs.map((t) =>
            t.tabId === tabId ? { ...t, sending: false, response: res.response } : t,
          ),
        });
        await persistState(
          collectionsChanged
            ? { ...res.snapshot, collections: state.collections }
            : res.snapshot,
          res.snapshot.history,
        );

        if (res.extractedNonSecrets.length > 0 || res.extractedSecrets.length > 0) {
          const names = [
            ...res.extractedNonSecrets.map((x) => x.key),
            ...res.extractedSecrets.map((k) => `${k} (secret)`),
          ];
          sdk.ui.toast({
            message: `Extracted: ${names.join(', ')}`,
            tone: 'info',
            durationMs: 2500,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setState({
          tabs: state.tabs.map((t) =>
            t.tabId === tabId
              ? {
                  ...t,
                  sending: false,
                  response: {
                    status: null,
                    statusText: 'Error',
                    ok: false,
                    durationMs: 0,
                    sizeBytes: 0,
                    truncated: false,
                    headers: {},
                    body: '',
                    contentType: '',
                    error: msg,
                    assertions: [],
                    extractions: [],
                    resolvedUrl: t.endpoint.url,
                    timestamp: new Date().toISOString(),
                  },
                }
              : t,
          ),
        });
      }
    },
    async previewImportRawText(content, origin = 'import') {
      return sdk.worker.call<ImportPreviewResult>(
        'import.previewParse',
        { content, origin },
        { projectId: state.projectId },
      );
    },
    async previewImportFromUrl(url) {
      const trimmed = url.trim();
      if (!trimmed) {
        throw new Error('Please enter a valid http(s) OpenAPI, Swagger, or Postman URL.');
      }
      return sdk.worker.call<ImportPreviewResult>(
        'import.previewUrl',
        { url: trimmed },
        { projectId: state.projectId },
      );
    },
    async importRawText(content, origin = 'import', selectedKeys) {
      const res = await sdk.worker.call<
        | { kind: 'curl'; endpoint: ApiEndpoint }
        | {
            kind: 'openapi' | 'postman';
            collectionId: string;
            collectionName: string;
            added: number;
            updated: number;
            snapshot: WorkspaceSnapshot;
          }
      >(
        'import.parse',
        {
          content,
          origin,
          ...(selectedKeys ? { selectedKeys } : {}),
        },
        { projectId: state.projectId },
      );

      if (res.kind === 'curl') {
        actions.openScratchTab(res.endpoint);
        return { message: `Imported cURL: ${res.endpoint.method} ${res.endpoint.name}` };
      }

      let firstEp: ApiEndpoint | undefined;
      const compactRes = res as typeof res & {
        collections?: CollectionSummary[];
        collectionIndex?: CollectionIndexPayload | null;
      };
      if (workerStorageMode === 'sqlite' && Array.isArray(compactRes.collections)) {
        const projected = applyCompactCollectionUpdate(
          compactRes.collections,
          compactRes.collectionIndex,
          res.collectionId,
        );
        applySnapshot(res.snapshot, { preserveCollections: true });
        firstEp = projected.find((c) => c.id === res.collectionId)?.endpoints[0];
      } else {
        applySnapshot(res.snapshot);
        setState({ activeCollectionId: res.collectionId });
        await persistState(res.snapshot);
        firstEp = res.snapshot.collections?.find((c) => c.id === res.collectionId)?.endpoints[0];
      }
      if (firstEp) {
        actions.openEndpointTab(res.collectionId, firstEp);
        if (res.kind === 'openapi') {
          setState({ viewMode: 'doc', tryItDrawerOpen: true });
        }
      }
      return {
        message: `Imported ${res.collectionName}: +${res.added} new, ${res.updated} updated`,
      };
    },
    async importFromUrl(url) {
      const trimmed = url.trim();
      if (!trimmed) {
        throw new Error('Please enter a valid http(s) OpenAPI, Swagger, or Postman URL.');
      }
      const res = await sdk.worker.call<{
        kind: 'openapi' | 'postman';
        collectionId: string;
        collectionName: string;
        added: number;
        updated: number;
        finalUrl: string;
        snapshot: WorkspaceSnapshot;
      }>('import.fetchUrl', { url: trimmed }, { projectId: state.projectId });

      let firstEp: ApiEndpoint | undefined;
      const compactRes = res as typeof res & {
        collections?: CollectionSummary[];
        collectionIndex?: CollectionIndexPayload | null;
      };
      if (workerStorageMode === 'sqlite' && Array.isArray(compactRes.collections)) {
        const projected = applyCompactCollectionUpdate(
          compactRes.collections,
          compactRes.collectionIndex,
          res.collectionId,
        );
        applySnapshot(res.snapshot, { preserveCollections: true });
        firstEp = projected.find((c) => c.id === res.collectionId)?.endpoints[0];
      } else {
        applySnapshot(res.snapshot);
        setState({ activeCollectionId: res.collectionId });
        await persistState(res.snapshot);
        firstEp = res.snapshot.collections?.find((c) => c.id === res.collectionId)?.endpoints[0];
      }
      if (firstEp) {
        actions.openEndpointTab(res.collectionId, firstEp);
        if (res.kind === 'openapi') {
          setState({ viewMode: 'doc', tryItDrawerOpen: true });
        }
      }
      return {
        message: `Imported ${res.collectionName}: +${res.added} new, ${res.updated} updated`,
      };
    },
    async importHubOfficialSpec(templateId, options) {
      const id = templateId.trim();
      if (!id) {
        throw new Error('Hub template ID is required.');
      }
      const startProjectId = state.projectId;
      const useCompact = workerStorageMode === 'sqlite';
      const res = await sdk.worker.call<{
        kind: 'openapi' | 'postman';
        templateId: string;
        collectionId: string;
        collectionName: string;
        added: number;
        updated: number;
        endpointCount: number;
        folderCount: number;
        finalUrl: string;
        sizeBytes: number;
        cached: boolean;
        snapshot?: WorkspaceSnapshot;
        collectionIndex?: CollectionIndexPayload | null;
        collections?: CollectionSummary[];
      }>(
        'hub.importOfficialSpec',
        {
          templateId: id,
          ...(options?.forceRefresh ? { forceRefresh: true } : {}),
          ...(useCompact ? { compactResponse: true } : {}),
        },
        { projectId: startProjectId },
      );

      if (state.projectId !== startProjectId) {
        return {
          message: `Imported ${res.collectionName}: ${res.endpointCount} endpoints (${res.folderCount} groups)`,
          cached: res.cached,
          endpointCount: res.endpointCount,
          folderCount: res.folderCount,
        };
      }

      let firstEp: ApiEndpoint | undefined;
      if (useCompact && res.collections) {
        applyCompactCollectionUpdate(res.collections, res.collectionIndex, res.collectionId);
        firstEp = state.collections.find((c) => c.id === res.collectionId)?.endpoints[0];
      } else if (res.snapshot) {
        applySnapshot(res.snapshot);
        setState({ activeCollectionId: res.collectionId });
        await persistState(res.snapshot);
        firstEp = res.snapshot.collections.find((c) => c.id === res.collectionId)?.endpoints[0];
      }
      if (firstEp) {
        actions.openEndpointTab(res.collectionId, firstEp);
        if (res.kind === 'openapi') {
          setState({ viewMode: 'doc', tryItDrawerOpen: true });
        }
      }
      return {
        message: `Imported ${res.collectionName}: ${res.endpointCount} endpoints (${res.folderCount} groups)${res.cached ? ' [cached]' : ''}`,
        cached: res.cached,
        endpointCount: res.endpointCount,
        folderCount: res.folderCount,
      };
    },
    async scanWorkspace() {
      const res = await sdk.worker.call<{
        added: number;
        updated: number;
        discoveredFiles: string[];
        cliTools: WorkspaceCliTool[];
        collections?: CollectionSummary[];
        activeCollectionIndex?: CollectionIndexPayload | null;
        snapshot: WorkspaceSnapshot;
      }>('workspace.scan', {}, { projectId: state.projectId });
      if (workerStorageMode === 'sqlite' && Array.isArray(res.collections)) {
        applyCompactCollectionUpdate(res.collections, res.activeCollectionIndex);
        applySnapshot(res.snapshot, { preserveCollections: true });
      } else {
        applySnapshot(res.snapshot);
        await persistState(res.snapshot);
      }
      return {
        message: `Scanned ${res.discoveredFiles.length} specs (+${res.added} new, ${res.updated} updated, ${res.cliTools.length} CLI configs)`,
      };
    },
    async saveEnvironments(envs, activeId) {
      setState({ environments: envs, activeEnvId: activeId });
      if (workerStorageMode === 'sqlite') {
        await sdk.worker.call(
          'environments.save',
          { environments: stripSecretsFromEnvs(envs), activeEnvironmentId: activeId },
          { projectId: state.projectId },
        );
      } else {
        await syncToWorker(state.collections, envs, activeId);
      }
    },
    async setEnvSecret(envId, key, value) {
      const snapshot = await sdk.worker.call<WorkspaceSnapshot>(
        'env.setSecret',
        { envId, key, value },
        { projectId: state.projectId },
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    async deleteEnvSecret(envId, key) {
      const snapshot = await sdk.worker.call<WorkspaceSnapshot>(
        'env.deleteSecret',
        { envId, key },
        { projectId: state.projectId },
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    async saveApifoxConfig(cfg) {
      const snapshot = await sdk.worker.call<WorkspaceSnapshot>(
        'apifox.setConfig',
        cfg,
        { projectId: state.projectId },
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    async syncApifox() {
      const res = await sdk.worker.call<{
        collectionId?: string;
        collectionName: string;
        added: number;
        updated: number;
        collections?: CollectionSummary[];
        collectionIndex?: CollectionIndexPayload | null;
        snapshot: WorkspaceSnapshot;
      }>('apifox.sync', {}, { projectId: state.projectId });
      if (workerStorageMode === 'sqlite' && Array.isArray(res.collections)) {
        applyCompactCollectionUpdate(res.collections, res.collectionIndex, res.collectionId);
        applySnapshot(res.snapshot, { preserveCollections: true });
      } else {
        applySnapshot(res.snapshot);
        await persistState(res.snapshot);
      }
      return {
        message: `Synced Apifox "${res.collectionName}": +${res.added} new, ${res.updated} updated`,
      };
    },
    async runCollectionStream(collectionId, folderId = null, endpointIds, datasetOptions) {
      activeStreamSub?.cancel();
      activeStreamSub = null;

      const col = state.collections.find((c) => c.id === collectionId);
      const folder = folderId ? col?.folders.find((f) => f.id === folderId) : null;

      setState({
        activeModal: state.activeModal === 'run-dataset' ? null : state.activeModal,
        batchRun: {
          running: true,
          runId: 'pending',
          collectionId,
          folderId: folderId ?? null,
          collectionName: col?.name ?? collectionId,
          folderName: folder?.name ?? null,
          ...(datasetOptions?.datasetName ? { datasetName: datasetOptions.datasetName } : {}),
          ...(datasetOptions?.datasetRows?.length ? { iterationCount: datasetOptions.datasetRows.length } : {}),
          total: 0,
          items: [],
          summary: null,
        },
      });

      try {
        activeStreamSub = await sdk.worker.openStream<CollectionRunStreamChunk, CollectionRunSummary>(
          'stream.runCollection',
          {
            collectionId,
            folderId,
            ...(endpointIds && endpointIds.length > 0 ? { endpointIds } : {}),
            ...(datasetOptions?.datasetRows && datasetOptions.datasetRows.length > 0
              ? { datasetRows: datasetOptions.datasetRows, datasetName: datasetOptions.datasetName }
              : {}),
            envId: state.activeEnvId,
          },
          {
            onChunk(chunk) {
              if (disposed) return;
              const current = state.batchRun;
              if (!current) return;
              if (chunk.kind === 'start') {
                setState({
                  batchRun: {
                    ...current,
                    runId: chunk.runId,
                    collectionName: chunk.collectionName,
                    folderName: chunk.folderName,
                    ...(chunk.datasetName ? { datasetName: chunk.datasetName } : {}),
                    ...(chunk.iterationCount ? { iterationCount: chunk.iterationCount } : {}),
                    total: chunk.total,
                  },
                });
              } else if (chunk.kind === 'item') {
                setState({
                  batchRun: {
                    ...current,
                    items: [...current.items, chunk.item],
                  },
                });
              } else if (chunk.kind === 'summary') {
                setState({
                  batchRun: {
                    ...current,
                    running: false,
                    summary: chunk.summary,
                    items: chunk.summary.items,
                  },
                });
              }
            },
            onEnd(result) {
              activeStreamSub = null;
              if (disposed) return;
              const current = state.batchRun;
              if (current) {
                setState({
                  batchRun: {
                    ...current,
                    running: false,
                    summary: result ?? current.summary,
                  },
                });
              }
            },
            onError(error) {
              activeStreamSub = null;
              if (disposed) return;
              const current = state.batchRun;
              if (current) {
                setState({
                  batchRun: {
                    ...current,
                    running: false,
                    error: error.message,
                  },
                });
              }
            },
          },
          { projectId: state.projectId },
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setState({
          batchRun: {
            running: false,
            runId: 'error',
            collectionId,
            folderId: folderId ?? null,
            collectionName: col?.name ?? collectionId,
            folderName: folder?.name ?? null,
            total: 0,
            items: [],
            summary: null,
            error: msg,
          },
        });
      }
    },
    cancelCollectionRun() {
      activeStreamSub?.cancel();
      activeStreamSub = null;
      if (state.batchRun) {
        setState({ batchRun: { ...state.batchRun, running: false } });
      }
    },
    clearBatchRun() {
      setState({ batchRun: null });
    },
    async startMockServer(port) {
      const mock = await sdk.worker.call<MockServerState>(
        'mock.start',
        typeof port === 'number' ? { port } : {},
        { projectId: state.projectId },
      );
      setState({ mock });
      sdk.ui.toast({
        message: `Mock server running at ${mock.baseUrl}`,
        tone: 'success',
        durationMs: 3000,
      });
    },
    async stopMockServer() {
      const mock = await sdk.worker.call<MockServerState>(
        'mock.stop',
        {},
        { projectId: state.projectId },
      );
      setState({ mock });
      sdk.ui.toast({ message: 'Mock server stopped', tone: 'info', durationMs: 2000 });
    },
    async applyMockBaseUrlToActiveEnv() {
      if (!state.mock.baseUrl) return;
      const activeId = state.activeEnvId ?? state.environments[0]?.id;
      if (!activeId) return;
      const nextEnvs = state.environments.map((env) => {
        if (env.id !== activeId) return env;
        const hasBase = env.variables.some((v) => v.key === 'baseUrl');
        const variables = hasBase
          ? env.variables.map((v) =>
              v.key === 'baseUrl' ? { ...v, value: state.mock.baseUrl!, enabled: true, secret: false } : v,
            )
          : [
              ...env.variables,
              {
                id: `var-mock-base`,
                key: 'baseUrl',
                value: state.mock.baseUrl!,
                secret: false,
                enabled: true,
              },
            ];
        return { ...env, baseUrl: state.mock.baseUrl!, variables, updatedAt: new Date().toISOString() };
      });
      await actions.saveEnvironments(nextEnvs, activeId);
      sdk.ui.toast({
        message: `baseUrl set to ${state.mock.baseUrl}`,
        tone: 'success',
        durationMs: 2500,
      });
    },
    async wsConnect(opts) {
      const next = await sdk.worker.call<WsSessionState>(
        'ws.connect',
        {
          url: opts.url,
          headers: opts.headers ?? [],
          protocols: opts.protocols ?? [],
          ...(opts.heartbeat ? { heartbeat: opts.heartbeat } : {}),
          ...(opts.reconnect ? { reconnect: opts.reconnect } : {}),
          envId: state.activeEnvId,
        },
        { projectId: state.projectId },
      );
      if (next && typeof next.status === 'string') {
        setState({ ws: next });
      }
      return next;
    },
    async wsSend(payload) {
      return await sdk.worker.call<{ ok: boolean; frame?: WsFrameRecord; error?: string }>(
        'ws.send',
        { payload },
        { projectId: state.projectId },
      );
    },
    async wsDisconnect() {
      const next = await sdk.worker.call<WsSessionState>(
        'ws.disconnect',
        {},
        { projectId: state.projectId },
      );
      if (next && typeof next.status === 'string') {
        setState({ ws: next });
      }
      return next;
    },
    async wsClear() {
      const next = await sdk.worker.call<WsSessionState>(
        'ws.clear',
        {},
        { projectId: state.projectId },
      );
      if (next && typeof next.status === 'string') {
        setState({ ws: next });
      }
      return next;
    },
    async saveWsSession(collectionId, rawSession) {
      const now = new Date().toISOString();
      const safeSession = sanitizeWsSessionForSave({
        ...rawSession,
        id: rawSession.id || `wss-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        updatedAt: now,
      });

      let nextCollections = [...state.collections];
      let targetColId =
        collectionId && nextCollections.some((c) => c.id === collectionId)
          ? collectionId
          : (nextCollections[0]?.id ?? null);

      let createdDefaultCol: ApiCollection | null = null;
      let nextWsSessions: ApiCollection['wsSessions'] | null = null;
      if (!targetColId) {
        const defaultCol: ApiCollection = {
          id: 'col-default',
          name: 'My APIs',
          folders: [],
          endpoints: [],
          wsSessions: [safeSession],
          source: { kind: 'manual' },
          updatedAt: now,
        };
        createdDefaultCol = defaultCol;
        nextCollections = [defaultCol];
        targetColId = defaultCol.id;
      } else {
        nextCollections = nextCollections.map((c) => {
          if (c.id !== targetColId) return c;
          const prevList = c.wsSessions ?? [];
          const exists = prevList.some((s) => s.id === safeSession.id);
          nextWsSessions = exists
            ? prevList.map((s) => (s.id === safeSession.id ? safeSession : s))
            : [...prevList, safeSession];
          return {
            ...c,
            wsSessions: nextWsSessions,
            updatedAt: now,
          };
        });
      }

      setState({
        collections: nextCollections,
        ...(createdDefaultCol ? { activeCollectionId: createdDefaultCol.id } : {}),
      });
      if (workerStorageMode === 'sqlite') {
        if (createdDefaultCol) {
          loadedCollectionIndexIds.add(createdDefaultCol.id);
          await sdk.worker.call(
            'collections.upsert',
            { collection: createdDefaultCol },
            { projectId: state.projectId },
          );
        } else if (nextWsSessions) {
          await sdk.worker.call(
            'collections.updateMeta',
            { collectionId: targetColId, wsSessions: nextWsSessions },
            { projectId: state.projectId },
          );
        }
      } else {
        await syncToWorker(nextCollections);
      }
      sdk.ui.toast({
        message: `Saved WS session "${safeSession.name}"`,
        tone: 'success',
        durationMs: 2200,
      });
      return { collectionId: targetColId, session: safeSession };
    },
    async deleteWsSession(collectionId, sessionId) {
      const now = new Date().toISOString();
      let nextWsSessions: ApiCollection['wsSessions'] | null = null;
      const nextCollections = state.collections.map((c) => {
        if (c.id !== collectionId) return c;
        nextWsSessions = (c.wsSessions ?? []).filter((s) => s.id !== sessionId);
        return {
          ...c,
          wsSessions: nextWsSessions,
          updatedAt: now,
        };
      });
      setState({ collections: nextCollections });
      if (workerStorageMode === 'sqlite' && nextWsSessions) {
        await sdk.worker.call(
          'collections.updateMeta',
          { collectionId, wsSessions: nextWsSessions },
          { projectId: state.projectId },
        );
      } else {
        await syncToWorker(nextCollections);
      }
      sdk.ui.toast({ message: 'Deleted WS session', tone: 'info', durationMs: 2000 });
    },
    openSseFromEndpoint(ep) {
      setState({
        activeModal: 'sse',
        sseDraft: {
          method: ep.method,
          url: ep.url,
          ...(ep.pathParams ? { pathParams: ep.pathParams.map((p) => ({ ...p })) } : {}),
          params: ep.params.map((p) => ({ ...p })),
          headers: ep.headers.map((h) => ({ ...h })),
          auth: ep.auth ? { ...ep.auth } : { type: 'none' },
          body: ep.body
            ? { ...ep.body, ...(ep.body.graphql ? { graphql: { ...ep.body.graphql } } : {}) }
            : { mode: 'none', content: '' },
          nonce: Date.now(),
        },
      });
    },
    async sseConnect(opts) {
      const next = await sdk.worker.call<SseSessionState>(
        'sse.connect',
        {
          method: opts.method ?? 'GET',
          url: opts.url,
          params: opts.params ?? [],
          headers: opts.headers ?? [],
          auth: opts.auth,
          body: opts.body,
          envId: state.activeEnvId,
        },
        { projectId: state.projectId },
      );
      if (next && typeof next.status === 'string') {
        setState({ sse: next });
      }
      return next;
    },
    async sseStop() {
      const next = await sdk.worker.call<SseSessionState>(
        'sse.stop',
        {},
        { projectId: state.projectId },
      );
      if (next && typeof next.status === 'string') {
        setState({ sse: next });
      }
      return next;
    },
    async sseClear() {
      const next = await sdk.worker.call<SseSessionState>(
        'sse.clear',
        {},
        { projectId: state.projectId },
      );
      if (next && typeof next.status === 'string') {
        setState({ sse: next });
      }
      return next;
    },
    async introspectActiveGraphql() {
      const tab = state.tabs.find((t) => t.tabId === state.activeTabId);
      if (!tab) return { ok: false, error: 'No active request tab.' };
      const targetTabId = tab.tabId;
      if (!tab.endpoint.url.trim()) {
        const error = 'Please enter a GraphQL endpoint URL first.';
        setState({
          graphqlSchemaErrors: { ...state.graphqlSchemaErrors, [targetTabId]: error },
        });
        return { ok: false, error };
      }
      const startHydrateSeq = hydrateSeq;
      const clearedErrors = { ...state.graphqlSchemaErrors };
      delete clearedErrors[targetTabId];
      setState({ graphqlIntrospectingTabId: targetTabId, graphqlSchemaErrors: clearedErrors });
      try {
        const res = await sdk.worker.call<
          | {
              ok: true;
              schema: GraphqlSchemaModel;
              durationMs?: number;
              status?: number;
              sourceUrl: string;
              fetchedAt: string;
            }
          | {
              ok: false;
              error: string;
              status?: number;
              sourceUrl?: string;
            }
        >(
          'graphql.introspect',
          {
            endpoint: tab.endpoint,
            envId: state.activeEnvId,
          },
          { projectId: state.projectId },
        );
        if (disposed || startHydrateSeq !== hydrateSeq || !state.tabs.some((t) => t.tabId === targetTabId)) {
          return { ok: false, error: 'Tab closed or project switched during introspection.' };
        }
        if (!res || !res.ok) {
          const errMsg = res?.error || 'Failed to fetch GraphQL schema.';
          setState({
            graphqlIntrospectingTabId:
              state.graphqlIntrospectingTabId === targetTabId ? null : state.graphqlIntrospectingTabId,
            graphqlSchemaErrors: { ...state.graphqlSchemaErrors, [targetTabId]: errMsg },
          });
          return { ok: false, error: errMsg };
        }
        const nextErrors = { ...state.graphqlSchemaErrors };
        delete nextErrors[targetTabId];
        setState({
          graphqlIntrospectingTabId:
            state.graphqlIntrospectingTabId === targetTabId ? null : state.graphqlIntrospectingTabId,
          graphqlSchemaErrors: nextErrors,
          graphqlSchemas: {
            ...state.graphqlSchemas,
            [targetTabId]: {
              schema: res.schema,
              fetchedAt: res.fetchedAt,
              sourceUrl: res.sourceUrl,
              durationMs: res.durationMs,
            },
          },
        });
        return { ok: true };
      } catch (err) {
        if (disposed || startHydrateSeq !== hydrateSeq || !state.tabs.some((t) => t.tabId === targetTabId)) {
          return { ok: false, error: 'Tab closed or project switched during introspection.' };
        }
        const errMsg = err instanceof Error ? err.message : String(err);
        setState({
          graphqlIntrospectingTabId:
            state.graphqlIntrospectingTabId === targetTabId ? null : state.graphqlIntrospectingTabId,
          graphqlSchemaErrors: { ...state.graphqlSchemaErrors, [targetTabId]: errMsg },
        });
        return { ok: false, error: errMsg };
      }
    },
    loadGraphqlSchemaFromText(raw, sourceLabel = 'manual') {
      const tab = state.tabs.find((t) => t.tabId === state.activeTabId);
      if (!tab) return { ok: false, error: 'No active request tab.' };
      const parsed = parseGraphqlIntrospection(raw);
      if (!parsed.ok) {
        setState({
          graphqlSchemaErrors: { ...state.graphqlSchemaErrors, [tab.tabId]: parsed.error },
        });
        return { ok: false, error: parsed.error };
      }
      const nextErrors = { ...state.graphqlSchemaErrors };
      delete nextErrors[tab.tabId];
      setState({
        graphqlSchemaErrors: nextErrors,
        graphqlSchemas: {
          ...state.graphqlSchemas,
          [tab.tabId]: {
            schema: parsed.schema,
            fetchedAt: new Date().toISOString(),
            sourceUrl: sourceLabel,
          },
        },
      });
      return { ok: true };
    },
    clearActiveGraphqlSchema() {
      const tabId = state.activeTabId;
      if (!tabId) return;
      const next = { ...state.graphqlSchemas };
      delete next[tabId];
      const nextErrors = { ...state.graphqlSchemaErrors };
      delete nextErrors[tabId];
      setState({ graphqlSchemas: next, graphqlSchemaErrors: nextErrors });
    },
    async clearHistory() {
      setState({ history: [] });
      if (workerStorageMode === 'sqlite') {
        await sdk.worker.call('history.clear', {}, { projectId: state.projectId });
      } else {
        await syncToWorker(state.collections, state.environments, state.activeEnvId, []);
      }
    },
    async hydrateProject(projectId) {
      await hydrateForProject(projectId);
    },
  };

  function useStore(projectId: string | null): ApiStudioStoreState {
    const [, setTick] = useState(0);
    useEffect(() => {
      const listener = () => setTick((t) => t + 1);
      listeners.add(listener);
      void hydrateForProject(projectId);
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
      disposed = true;
      activeStreamSub?.cancel();
      activeStreamSub = null;
      unsubWorkerEvents?.();
      unsubWorkerEvents = null;
      if (mockKeepaliveTimer) {
        clearInterval(mockKeepaliveTimer);
        mockKeepaliveTimer = null;
      }
      listeners.clear();
    },
    actions,
  };
}
