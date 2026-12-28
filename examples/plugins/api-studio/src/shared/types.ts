/**
 * @file 定义 API Studio 插件前后端共享的统一数据模型与契约类型。
 * @implementation 一次到位覆盖 Phase 1～3 与文档模式所需的集合/目录/接口定义、结构化 OpenAPI 文档元数据（参数/多状态响应/鉴权说明）、加密环境变量、JSONPath 提取与断言、OpenAPI 响应契约校验、脱敏历史记录、Apifox 同步配置、流式批量回归与本地 Mock Server 状态。
 * @updated 2026-12-19T07:22:00-08:00
 */

export const PLUGIN_ID = 'community.api-studio' as const;
export const STORAGE_STATE_KEY = 'api-studio:state:v1' as const;
export const STORAGE_HISTORY_KEY = 'api-studio:history:v1' as const;
export const MAX_HISTORY_ENTRIES = 50;
export const MAX_RESPONSE_BYTES = 512 * 1024;
export const MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_BINARY_RESPONSE_BYTES = 2 * 1024 * 1024;
export const MAX_WS_MESSAGES = 200;
export const MAX_WS_FRAME_CHARS = 65_536;
export const MAX_SSE_EVENTS = 500;
export const MAX_SSE_EVENT_CHARS = 131_072;
export const MAX_SSE_AGGREGATED_CHARS = 200_000;
export const DEFAULT_HTTP_TIMEOUT_MS = 8_500;
export const MAX_RPC_HTTP_TIMEOUT_MS = 9_000;
export const REDACTED_VALUE = '***REDACTED***';

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

export const PARAM_VALUE_TYPES = ['string', 'integer', 'number', 'boolean', 'array'] as const;

export type ParamValueType = (typeof PARAM_VALUE_TYPES)[number];

export interface KeyValueRow {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  type?: ParamValueType;
  description?: string;
  required?: boolean;
}

export type OAuth2GrantType = 'client_credentials' | 'authorization_code';

export interface OAuth2AuthConfig {
  type: 'oauth2';
  grantType: OAuth2GrantType;
  tokenUrl: string;
  authUrl?: string;
  clientId: string;
  clientSecret: string;
  scope?: string;
  redirectUri?: string;
  usePkce?: boolean;
  tokenPrefix?: string;
  /** ISO timestamp when stored access token expires (safe metadata). */
  expiresAt?: string;
  /** Safe UI flags; actual clientSecret / accessToken / refreshToken live in host credentials vault. */
  hasStoredSecret?: boolean;
  hasAccessToken?: boolean;
  hasRefreshToken?: boolean;
}

export type AuthConfig =
  | { type: 'none' }
  | { type: 'inherit' }
  | { type: 'bearer'; token: string; hasStoredSecret?: boolean }
  | { type: 'basic'; username: string; password: string; hasStoredSecret?: boolean }
  | {
      type: 'apikey';
      key: string;
      value: string;
      in: 'header' | 'query';
      hasStoredSecret?: boolean;
    }
  | OAuth2AuthConfig;

export type BodyMode =
  | 'none'
  | 'json'
  | 'graphql'
  | 'text'
  | 'form-urlencoded'
  | 'form-data'
  | 'binary'
  | 'raw';

export interface GraphqlBodyConfig {
  query: string;
  variables?: string;
  operationName?: string;
}

export interface FormDataFieldRow {
  id: string;
  key: string;
  fieldType: 'text' | 'file';
  value: string;
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  sizeBytes?: number;
  enabled: boolean;
  description?: string;
}

export interface BinaryBodyConfig {
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  sizeBytes?: number;
}

export interface BodyConfig {
  mode: BodyMode;
  content: string;
  contentType?: string;
  formRows?: KeyValueRow[];
  formDataRows?: FormDataFieldRow[];
  binary?: BinaryBodyConfig;
  graphql?: GraphqlBodyConfig;
}

export interface SharedRequestDefaults {
  auth?: AuthConfig;
  headers?: KeyValueRow[];
  params?: KeyValueRow[];
  cookies?: KeyValueRow[];
}

export interface ExtractionRule {
  id: string;
  enabled: boolean;
  source: 'jsonpath' | 'header' | 'status';
  expression: string;
  targetVar: string;
  secret?: boolean;
}

export type AssertionType =
  | 'status'
  | 'jsonpath-exists'
  | 'jsonpath-equals'
  | 'jsonpath-contains'
  | 'latency-lt';

export interface AssertionRule {
  id: string;
  enabled: boolean;
  type: AssertionType;
  expression?: string;
  expected: string;
}

export type PreProcessorStep =
  | {
      id: string;
      enabled: boolean;
      type: 'setVar';
      targetVar: string;
      value: string;
      secret?: boolean;
    }
  | {
      id: string;
      enabled: boolean;
      type: 'wait';
      delayMs: number;
    }
  | {
      id: string;
      enabled: boolean;
      type: 'runEndpoint';
      endpointId: string;
    };

export interface PreProcessorResult {
  stepId: string;
  type: PreProcessorStep['type'];
  ok: boolean;
  durationMs: number;
  summary: string;
  error?: string;
}

export interface EndpointRequestSettings {
  timeoutMs?: number;
  followRedirects?: boolean;
  maxRedirects?: number;
  encodePath?: boolean;
  useCookieJar?: boolean;
  strictAdditionalProperties?: boolean;
}

export interface ApiEndpointCase {
  id: string;
  name: string;
  description?: string;
  pathParams?: KeyValueRow[];
  params: KeyValueRow[];
  headers: KeyValueRow[];
  cookies?: KeyValueRow[];
  body: BodyConfig;
  assertions: AssertionRule[];
  expectedResponseStatus?: string;
  updatedAt: string;
}

export interface CookieJarEntry {
  id: string;
  domain: string;
  hostOnly?: boolean;
  path: string;
  name: string;
  value: string;
  expires?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
  enabled: boolean;
  updatedAt: string;
}

export interface EndpointSourceMeta {
  kind: 'manual' | 'curl' | 'openapi' | 'postman' | 'apifox' | 'workspace-scan';
  origin?: string;
  externalId?: string;
  operationId?: string;
  syncedAt?: string;
}

export type EndpointParameterLocation = 'path' | 'query' | 'header' | 'cookie';

export interface EndpointParameterDoc {
  name: string;
  in: EndpointParameterLocation;
  required: boolean;
  type: string;
  format?: string;
  description?: string;
  example?: string;
  defaultValue?: string;
  enum?: string[];
  deprecated?: boolean;
}

export interface EndpointResponseDoc {
  statusCode: string;
  description?: string;
  contentType?: string;
  schema?: Record<string, unknown>;
  example?: unknown;
}

export interface EndpointSecurityDoc {
  name: string;
  type: 'http' | 'apiKey' | 'oauth2' | 'openIdConnect' | 'other';
  scheme?: string;
  bearerFormat?: string;
  in?: 'header' | 'query' | 'cookie';
  paramName?: string;
  description?: string;
  scopes?: string[];
}

export interface EndpointDocMeta {
  deprecated?: boolean;
  tags?: string[];
  requestBodyContentType?: string;
  requestBodyDescription?: string;
  requestBodyRequired?: boolean;
  parameters?: EndpointParameterDoc[];
  responses?: EndpointResponseDoc[];
  security?: EndpointSecurityDoc[];
}

export interface ApiEndpoint {
  id: string;
  name: string;
  folderId?: string | null;
  method: HttpMethod;
  url: string;
  description?: string;
  pathParams?: KeyValueRow[];
  params: KeyValueRow[];
  headers: KeyValueRow[];
  cookies?: KeyValueRow[];
  disabledInheritedHeaders?: string[];
  disabledInheritedParams?: string[];
  disabledInheritedCookies?: string[];
  preProcessors?: PreProcessorStep[];
  settings?: EndpointRequestSettings;
  auth: AuthConfig;
  body: BodyConfig;
  extractions: ExtractionRule[];
  assertions: AssertionRule[];
  requestSchema?: Record<string, unknown>;
  responseSchema?: Record<string, unknown>;
  validationEnabled?: boolean;
  expectedResponseStatus?: string;
  cases?: ApiEndpointCase[];
  mockRules?: MockExpectationRule[];
  docMeta?: EndpointDocMeta;
  source?: EndpointSourceMeta;
  updatedAt: string;
}

export interface ApiFolder {
  id: string;
  name: string;
  parentId?: string | null;
  defaults?: SharedRequestDefaults;
  source?: EndpointSourceMeta;
}

export interface ApiServerSpec {
  url: string;
  description?: string;
}

export interface ApiDataModel {
  id: string;
  collectionId: string;
  name: string;
  folderPath?: string;
  description?: string;
  schema: Record<string, unknown>;
  source?: EndpointSourceMeta;
  updatedAt: string;
}

export interface DataModelIndexItem {
  id: string;
  collectionId: string;
  name: string;
  folderPath?: string;
  description?: string;
  rootType: string;
  usageCount?: number;
  updatedAt: string;
}

export interface SchemaUsageRef {
  kind: 'endpoint' | 'schema';
  id: string;
  name: string;
  method?: HttpMethod;
  location?: string;
}

export interface ApiCollection {
  id: string;
  name: string;
  version?: string;
  description?: string;
  servers?: ApiServerSpec[];
  defaults?: SharedRequestDefaults;
  folders: ApiFolder[];
  endpoints: ApiEndpoint[];
  schemas?: ApiDataModel[];
  wsSessions?: WsSavedSession[];
  source?: EndpointSourceMeta;
  updatedAt: string;
}

export interface EnvVariable {
  id: string;
  key: string;
  /** Empty string for secret variables in storage/client state; actual secret is stored in host credentials vault. */
  value: string;
  secret: boolean;
  enabled: boolean;
  hasSecret?: boolean;
}

export interface ApiEnvironment {
  id: string;
  name: string;
  baseUrl?: string;
  variables: EnvVariable[];
  updatedAt: string;
}

export interface AssertionResult {
  ruleId: string;
  type: AssertionType;
  expression?: string;
  expected: string;
  actual: string;
  passed: boolean;
  message: string;
}

export interface ExtractionResult {
  ruleId: string;
  targetVar: string;
  secret: boolean;
  valuePreview: string;
  ok: boolean;
  error?: string;
}

export interface SchemaViolation {
  path: string;
  kind:
    | 'missing-required'
    | 'type-mismatch'
    | 'enum-mismatch'
    | 'format-mismatch'
    | 'constraint-mismatch'
    | 'additional-property';
  expected: string;
  actual: string;
  message: string;
}

export interface SchemaValidationResult {
  checked: boolean;
  valid: boolean;
  statusCode?: string;
  violations: SchemaViolation[];
  checkedAt: string;
}

export interface ActualRequestCookie {
  name: string;
  value: string;
}

export interface ActualRequestSnapshot {
  method: HttpMethod;
  url: string;
  headers: Record<string, string>;
  cookies: ActualRequestCookie[];
  body?: string;
  bodyTruncated?: boolean;
}

export interface HttpResponseRecord {
  status: number | null;
  statusText: string;
  ok: boolean;
  durationMs: number;
  sizeBytes: number;
  truncated: boolean;
  headers: Record<string, string>;
  body: string;
  contentType: string;
  isBinary?: boolean;
  bodyBase64?: string;
  fileName?: string;
  error?: string;
  assertions: AssertionResult[];
  extractions: ExtractionResult[];
  schemaValidation?: SchemaValidationResult;
  resolvedUrl: string;
  redactedCurl?: string;
  actualRequest?: ActualRequestSnapshot;
  preProcessorResults?: PreProcessorResult[];
  timestamp: string;
}

export interface HistoryEntry {
  id: string;
  timestamp: string;
  method: HttpMethod;
  url: string;
  endpointId?: string;
  endpointName?: string;
  status: number | null;
  durationMs: number;
  sizeBytes: number;
  ok: boolean;
  error?: string;
  requestSnapshot: {
    method: HttpMethod;
    url: string;
    headers: KeyValueRow[];
    pathParams?: KeyValueRow[];
    params: KeyValueRow[];
    body: BodyConfig;
  };
  responseSummary: {
    status: number | null;
    statusText: string;
    headers: Record<string, string>;
    bodyPreview: string;
    assertionsPassed: number;
    assertionsTotal: number;
    schemaValid?: boolean;
  };
}

export interface ApifoxConfig {
  baseUrl: string;
  projectId: string;
  branchId?: string;
  folderId?: string;
  locale?: string;
  hasToken: boolean;
  lastSyncedAt?: string;
}

export type TestDatasetRow = Record<string, string>;

export type MockMatchLocation = 'query' | 'header' | 'body';
export type MockMatchOperator = 'equals' | 'contains' | 'exists';

export interface MockMatchCondition {
  id: string;
  location: MockMatchLocation;
  key: string;
  operator: MockMatchOperator;
  value: string;
}

export interface MockExpectationRule {
  id: string;
  name: string;
  enabled: boolean;
  conditions: MockMatchCondition[];
  statusCode: number;
  delayMs?: number;
  headers?: KeyValueRow[];
  body: string;
}

export interface MockServerState {
  running: boolean;
  port: number | null;
  baseUrl: string | null;
  routeCount: number;
  startedAt: string | null;
  lastRequestAt: string | null;
  requestCount: number;
}

export type WsConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export type WsHeartbeatMode = 'ping' | 'payload';

export interface WsHeartbeatConfig {
  enabled: boolean;
  intervalMs: number;
  mode: WsHeartbeatMode;
  payload?: string;
}

export interface WsReconnectConfig {
  enabled: boolean;
  maxAttempts: number;
  initialDelayMs: number;
  maxDelayMs: number;
}

export interface WsSavedSession {
  id: string;
  name: string;
  url: string;
  protocols: string[];
  headers: KeyValueRow[];
  heartbeat?: WsHeartbeatConfig;
  reconnect?: WsReconnectConfig;
  samplePayload?: string;
  updatedAt: string;
}

export interface WsFrameRecord {
  id: string;
  direction: 'sent' | 'received' | 'system';
  payload: string;
  sizeBytes: number;
  truncated?: boolean;
  timestamp: string;
}

export interface WsSessionState {
  status: WsConnectionStatus;
  url: string;
  redactedUrl: string;
  protocol?: string;
  connectedAt?: string;
  lastError?: string;
  heartbeat?: WsHeartbeatConfig;
  reconnect?: WsReconnectConfig;
  reconnectAttempt?: number;
  nextReconnectAt?: string;
  pingsSent?: number;
  pongsReceived?: number;
  lastRttMs?: number;
  messages: WsFrameRecord[];
}

export type WsEventPayload =
  | { type: 'state'; state: WsSessionState }
  | { type: 'frame'; frame: WsFrameRecord };

export type SseConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'streaming'
  | 'completed'
  | 'stopped'
  | 'error';

export interface SseEventRecord {
  id: string;
  seq: number;
  event: string;
  eventId?: string;
  retryMs?: number;
  data: string;
  sizeBytes: number;
  truncated?: boolean;
  timestamp: string;
  elapsedMs: number;
  llmDelta?: string;
  llmReasoningDelta?: string;
}

export interface SseSessionState {
  status: SseConnectionStatus;
  method: HttpMethod;
  url: string;
  redactedUrl: string;
  httpStatus?: number;
  statusText?: string;
  responseHeaders?: Record<string, string>;
  startedAt?: string;
  completedAt?: string;
  ttftMs?: number;
  durationMs?: number;
  totalBytes: number;
  eventCount: number;
  droppedEvents: number;
  aggregatedText: string;
  aggregatedReasoning: string;
  aggregatedTruncated?: boolean;
  lastError?: string;
  events: SseEventRecord[];
}

export interface SseStreamStatsDelta {
  ttftMs?: number;
  durationMs: number;
  totalBytes: number;
  eventCount: number;
  droppedEvents: number;
  aggregatedTruncated?: boolean;
}

export type SseEventPayload =
  | { type: 'state'; state: SseSessionState }
  | { type: 'event'; event: SseEventRecord; stats: SseStreamStatsDelta };

export interface WorkspaceCliTool {
  kind: 'bruno' | 'apifox';
  label: string;
  configPath: string;
  command: string;
  cwdRelative?: string;
}

export interface CollectionRunItemResult {
  index: number;
  total: number;
  endpointId: string;
  endpointName: string;
  iterationIndex?: number;
  rowLabel?: string;
  caseId?: string;
  caseName?: string;
  method: HttpMethod;
  url: string;
  status: number | null;
  ok: boolean;
  passed: boolean;
  durationMs: number;
  sizeBytes: number;
  error?: string;
  assertionsPassed: number;
  assertionsTotal: number;
  failedAssertions: AssertionResult[];
  schemaValid?: boolean;
  schemaViolations?: SchemaViolation[];
}

export interface CollectionRunSummary {
  runId: string;
  collectionId: string;
  collectionName: string;
  folderId?: string | null;
  folderName?: string | null;
  datasetName?: string;
  iterationCount?: number;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  total: number;
  passed: number;
  failed: number;
  items: CollectionRunItemResult[];
}

export type CollectionRunStreamChunk =
  | {
      kind: 'start';
      runId: string;
      collectionId: string;
      collectionName: string;
      folderId?: string | null;
      folderName?: string | null;
      datasetName?: string;
      iterationCount?: number;
      total: number;
    }
  | {
      kind: 'item';
      runId: string;
      item: CollectionRunItemResult;
    }
  | {
      kind: 'summary';
      runId: string;
      summary: CollectionRunSummary;
    };

export interface PersistedPluginState {
  collections: ApiCollection[];
  collectionManifest?: Array<{ id: string; chunkCount: number }>;
  environments: ApiEnvironment[];
  activeEnvId: string | null;
  apifox: ApifoxConfig;
  cookies?: CookieJarEntry[];
}

export interface WorkspaceSnapshot extends PersistedPluginState {
  history: HistoryEntry[];
  mock: MockServerState;
  cliTools: WorkspaceCliTool[];
}

export interface EndpointIndexItem {
  id: string;
  folderId?: string | null;
  name: string;
  method: HttpMethod;
  url: string;
  description?: string;
  tags?: string[];
  hasResponseSchema?: boolean;
  caseCount?: number;
  cases?: Array<{ id: string; name: string }>;
  updatedAt: string;
}

export interface CollectionSummary {
  id: string;
  name: string;
  version?: string;
  description?: string;
  servers?: ApiServerSpec[];
  defaults?: SharedRequestDefaults;
  folders: ApiFolder[];
  wsSessions?: WsSavedSession[];
  source?: EndpointSourceMeta;
  endpointCount: number;
  schemaCount?: number;
  updatedAt: string;
}

export interface CollectionIndexPayload {
  collection: CollectionSummary;
  endpoints: EndpointIndexItem[];
  schemas?: DataModelIndexItem[];
}

export interface WorkspaceBootstrapPayload {
  storageMode: 'sqlite' | 'memory';
  migratedFromKv: boolean;
  collections: CollectionSummary[];
  activeCollectionId: string | null;
  activeCollectionIndex: CollectionIndexPayload | null;
  environments: ApiEnvironment[];
  activeEnvironmentId: string | null;
  cookieJar: CookieJarEntry[];
  apifoxConfig: ApifoxConfig;
  history: HistoryEntry[];
  mock: MockServerState;
}

export function createEmptyEndpoint(overrides?: Partial<ApiEndpoint>): ApiEndpoint {
  const now = new Date().toISOString();
  return {
    id: overrides?.id ?? `ep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: overrides?.name ?? 'New Request',
    folderId: overrides?.folderId ?? null,
    method: overrides?.method ?? 'GET',
    url: overrides?.url ?? '',
    description: overrides?.description,
    ...(overrides?.pathParams ? { pathParams: overrides.pathParams } : {}),
    params: overrides?.params ?? [],
    headers: overrides?.headers ?? [],
    ...(overrides?.cookies ? { cookies: overrides.cookies } : {}),
    ...(overrides?.preProcessors ? { preProcessors: overrides.preProcessors } : {}),
    ...(overrides?.settings ? { settings: overrides.settings } : {}),
    auth: overrides?.auth ?? { type: 'none' },
    body: overrides?.body ?? { mode: 'none', content: '' },
    extractions: overrides?.extractions ?? [],
    assertions: overrides?.assertions ?? [],
    requestSchema: overrides?.requestSchema,
    responseSchema: overrides?.responseSchema,
    ...(overrides?.validationEnabled !== undefined
      ? { validationEnabled: overrides.validationEnabled }
      : {}),
    ...(overrides?.expectedResponseStatus !== undefined
      ? { expectedResponseStatus: overrides.expectedResponseStatus }
      : {}),
    ...(overrides?.mockRules ? { mockRules: overrides.mockRules } : {}),
    docMeta: overrides?.docMeta,
    source: overrides?.source ?? { kind: 'manual' },
    updatedAt: overrides?.updatedAt ?? now,
  };
}

export function createEmptyDataModel(
  collectionId: string,
  overrides?: Partial<ApiDataModel>,
): ApiDataModel {
  const now = new Date().toISOString();
  return {
    id:
      overrides?.id ??
      `schema-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    collectionId,
    name: overrides?.name ?? 'NewModel',
    ...(overrides?.folderPath ? { folderPath: overrides.folderPath } : {}),
    ...(overrides?.description ? { description: overrides.description } : {}),
    schema: overrides?.schema ?? { type: 'object', properties: {}, required: [] },
    source: overrides?.source ?? { kind: 'manual' },
    updatedAt: overrides?.updatedAt ?? now,
  };
}
