/**
 * @file 定义 API Studio 接口文档元数据、集合、目录、数据模型、环境与 Mock 规则类型。
 * @implementation 串联 OpenAPI 参数/响应/鉴权文档结构、`ApiEndpoint`、`ApiCollection`、`ApiEnvironment` 及本地 Mock 服务状态。
 * @updated 2026-12-29T23:25:00-08:00
 */
import type { HttpMethod, KeyValueRow } from './base.js';
import type { WsSavedSession } from './realtime.js';
import type {
  ApiEndpointCase,
  AssertionRule,
  AuthConfig,
  BodyConfig,
  EndpointRequestSettings,
  ExtractionRule,
  PreProcessorStep,
  SharedRequestDefaults,
} from './request.js';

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
