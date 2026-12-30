/**
 * @file 定义 API Studio 请求鉴权、请求体、前后置处理器、断言提取与 Cookie Jar 类型。
 * @implementation 覆盖 OAuth2/Bearer/Basic/APIKey 鉴权、GraphQL/FormData/Binary 请求体、用例与请求设置结构。
 * @updated 2026-12-29T23:25:00-08:00
 */
import type { KeyValueRow } from './base.js';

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
