/**
 * @file 定义 API Studio 执行结果、历史记录、批量回归、工作区快照类型及默认工厂函数。
 * @implementation 包含断言与契约校验结果、真实请求快照、集合运行流式块、索引载荷，以及 `createEmptyEndpoint` 和 `createEmptyDataModel`。
 * @updated 2026-12-29T23:25:00-08:00
 */
import type { HttpMethod, KeyValueRow } from './base.js';
import type {
  ApiCollection,
  ApiDataModel,
  ApiEndpoint,
  ApiEnvironment,
  ApiFolder,
  ApiServerSpec,
  DataModelIndexItem,
  EndpointSourceMeta,
  MockServerState,
} from './models.js';
import type { WsSavedSession } from './realtime.js';
import type {
  AssertionType,
  BodyConfig,
  CookieJarEntry,
  PreProcessorResult,
  SharedRequestDefaults,
} from './request.js';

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
