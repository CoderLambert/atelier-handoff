/**
 * @file examples/plugins/api-studio/src/client/store/types.ts
 * @implementation API Studio 前端 Store 的公共状态接口、控制器契约与内部运行时上下文类型定义。
 * @updated 2026-12-26
 */

import type { AtelierHostSDK, AtelierHostWorkerStreamSubscription } from '@atelier/plugin-sdk';
import type {
  ApiCollection,
  ApiDataModel,
  ApiEndpoint,
  ApiEndpointCase,
  ApiEnvironment,
  AuthConfig,
  ApifoxConfig,
  BodyConfig,
  CollectionIndexPayload,
  CollectionRunItemResult,
  CollectionRunSummary,
  CollectionSummary,
  CookieJarEntry,
  DataModelIndexItem,
  HistoryEntry,
  HttpMethod,
  HttpResponseRecord,
  KeyValueRow,
  MockServerState,
  OAuth2AuthConfig,
  PersistedPluginState,
  SchemaUsageRef,
  SharedRequestDefaults,
  SseSessionState,
  TestDatasetRow,
  WorkspaceBootstrapPayload,
  WorkspaceCliTool,
  WorkspaceSnapshot,
  WsFrameRecord,
  WsHeartbeatConfig,
  WsReconnectConfig,
  WsSavedSession,
  WsSessionState,
} from '../../shared/types.js';
import type { GraphqlSchemaModel } from '../../shared/graphql.js';
import type { LoadTestSummary } from '../../shared/load-test.js';
import type { CollectionMergeDiffSummary } from '../../shared/importers.js';
import type { StudioLocale } from '../i18n.js';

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
  datasetRunTarget: {
    collectionId: string;
    folderId?: string | null;
    collectionName: string;
    folderName?: string | null;
  } | null;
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
    openDatasetRunModal(target: {
      collectionId: string;
      folderId?: string | null;
      collectionName: string;
      folderName?: string | null;
    }): void;
    saveScopeDefaults(target: ScopeDefaultsTarget, defaults: SharedRequestDefaults): Promise<void>;
    fetchOAuth2Token(
      scopeKind: 'endpoint' | 'folder' | 'collection',
      scopeId: string,
      config: OAuth2AuthConfig,
      grantType?: 'client_credentials' | 'refresh_token',
    ): Promise<{
      ok: boolean;
      hasAccessToken: boolean;
      hasRefreshToken: boolean;
      hasStoredSecret: boolean;
      expiresAt?: string;
    }>;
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
    ): Promise<{
      ok: boolean;
      hasAccessToken: boolean;
      hasRefreshToken: boolean;
      hasStoredSecret: boolean;
      expiresAt?: string;
    }>;
    clearOAuth2Token(
      scopeKind: 'endpoint' | 'folder' | 'collection',
      scopeId: string,
    ): Promise<void>;
    setActiveEnv(envId: string | null): Promise<void>;
    openEndpointTab(collectionId: string, endpoint: ApiEndpoint): void;
    openEndpointCaseTab(
      collectionId: string,
      endpoint: ApiEndpoint,
      testCase: ApiEndpointCase,
    ): void;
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
    runLoadTest(config: {
      totalRequests: number;
      concurrency: number;
      timeoutMs?: number;
    }): Promise<LoadTestSummary>;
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
    runCollectionStream(
      collectionId: string,
      folderId?: string | null,
      endpointIds?: string[],
      datasetOptions?: { datasetRows?: TestDatasetRow[]; datasetName?: string },
    ): Promise<void>;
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

export interface StoreMutableRefs {
  loadedProjectKey: string | null;
  hydrateSeq: number;
  unsubWorkerEvents: (() => void) | null;
  activeStreamSub: AtelierHostWorkerStreamSubscription | null;
  mockKeepaliveTimer: ReturnType<typeof setInterval> | null;
  disposed: boolean;
  workerStorageMode: 'sqlite' | 'memory';
  collectionsVersion: number;
  loadedCollectionIndexIds: Set<string>;
  hydratedEndpointIds: Set<string>;
  inflightEndpointLoads: Map<string, Promise<ApiEndpoint | null>>;
  loadedSchemaMapIds: Set<string>;
  inflightSchemaMaps: Map<string, Promise<Record<string, Record<string, unknown>>>>;
  lastPersistedChunks: Map<string, { json: string; chunkCount: number }>;
}

export interface StoreRuntime {
  sdk: AtelierHostSDK;
  getState: () => ApiStudioStoreState;
  setState: (patch: Partial<ApiStudioStoreState>) => void;
  refs: StoreMutableRefs;
  getActions: () => ApiStudioStoreController['actions'];
}

export interface StoreHydration {
  applyBootstrap: (bootstrap: WorkspaceBootstrapPayload) => void;
  ensureEndpointHydrated: (collectionId: string, endpointId: string) => Promise<ApiEndpoint | null>;
  ensureCollectionIndexLoaded: (collectionId: string) => Promise<void>;
  ensureSchemaMapLoaded: (
    collectionId: string | null | undefined,
    force?: boolean,
  ) => Promise<Record<string, Record<string, unknown>>>;
  callWorkerStateSync: (
    payload: {
      collections: ApiCollection[];
      environments: ApiEnvironment[];
      activeEnvId: string | null;
      history: HistoryEntry[];
    },
    projectId: string | null,
  ) => Promise<WorkspaceSnapshot>;
  persistState: (
    next?: Partial<PersistedPluginState>,
    nextHistory?: HistoryEntry[],
  ) => Promise<void>;
  applySnapshot: (snapshot: WorkspaceSnapshot, options?: { preserveCollections?: boolean }) => void;
  applyCompactCollectionUpdate: (
    summaries: CollectionSummary[],
    activeIndex: CollectionIndexPayload | null | undefined,
    preferredActiveId?: string | null,
  ) => ApiCollection[];
  registerWorkerEventListener: (
    projectId: string | null,
    seq: number,
  ) => Promise<(() => void) | null>;
  hydrateForProject: (projectId: string | null) => Promise<void>;
  syncToWorker: (
    nextCollections: ApiCollection[],
    nextEnvs?: ApiEnvironment[],
    nextActiveEnvId?: string | null,
    nextHistory?: HistoryEntry[],
  ) => Promise<void>;
}
