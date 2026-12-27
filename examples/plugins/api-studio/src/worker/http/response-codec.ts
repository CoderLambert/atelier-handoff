/**
 * @file 提供 HTTP 执行引擎的契约类型、流式响应读取、跨源头剥离与脱敏历史记录构建。
 * @implementation 隔离二进制 Content-Type 判定、带上限流式 body 读取、响应 Schema 匹配、Set-Cookie 提取与 MCP/History 脱敏快照构造。
 * @updated 2026-12-26T19:45:00-08:00
 */
import { randomUUID } from 'node:crypto';
import type { DnsLookupFn } from '../safe-http.js';
import { splitCombinedSetCookieHeader } from '../../shared/cookie-jar.js';
import { redactGraphqlBodyConfig } from '../../shared/graphql.js';
import {
  REDACTED_VALUE,
  isSensitiveBodyKey,
  isSensitiveHeaderName,
  redactBodyContent,
  redactExecutionResponse,
  redactHeadersRecord,
  redactKeyValueRows,
  redactSecretsInString,
  redactUrl,
} from '../../shared/redaction.js';
import type {
  ApiCollection,
  ApiEndpoint,
  ApiEnvironment,
  CookieJarEntry,
  HistoryEntry,
  HttpResponseRecord,
} from '../../shared/types.js';

export const MAX_SSRF_REDIRECTS = 5;
export const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface SecretResolver {
  getEnvSecret(envId: string, varKey: string): Promise<string | null>;
  setEnvSecret(envId: string, varKey: string, value: string): Promise<void>;
  getEndpointAuthSecret?(endpointId: string): Promise<string | null>;
  getScopedAuthSecret?(
    scopeKind: 'endpoint' | 'folder' | 'collection',
    scopeId: string,
  ): Promise<string | null>;
  getOAuth2Token?(
    scopeKind: 'endpoint' | 'folder' | 'collection',
    scopeId: string,
    tokenKind: 'access' | 'refresh',
  ): Promise<string | null>;
  setOAuth2Tokens?(
    scopeKind: 'endpoint' | 'folder' | 'collection',
    scopeId: string,
    tokens: { accessToken: string; refreshToken?: string; expiresAt?: string },
  ): Promise<void>;
}

export type { DnsLookupFn };

export interface ExecuteHttpRequestOptions {
  endpoint: ApiEndpoint;
  collection?: ApiCollection | null;
  environment: ApiEnvironment | null;
  secrets: SecretResolver;
  cookieJar?: readonly CookieJarEntry[];
  schemaRootDoc?: Record<string, unknown>;
  resolveEndpointById?: (endpointId: string) => ApiEndpoint | null;
  preProcessorDepth?: number;
  timeoutMs?: number;
  allowLongTimeout?: boolean;
  blockCloudMetadata?: boolean;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  dnsLookup?: DnsLookupFn;
  extraSecretValues?: readonly string[];
  extraSecretKeys?: readonly string[];
  onNonSecretExtracted?: (envId: string, varKey: string, value: string) => void;
}

export interface ExecuteHttpRequestResult {
  response: HttpResponseRecord;
  historyEntry: HistoryEntry;
  extractedNonSecrets: Array<{ key: string; value: string }>;
  extractedSecrets: string[];
  secretValues: string[];
  updatedCookieJar?: CookieJarEntry[];
}

export function isBinaryContentType(contentType: string, contentDisposition = ''): boolean {
  const ct = contentType.toLowerCase().split(';')[0]?.trim() ?? '';
  if (ct === 'image/svg+xml') return false;
  if (
    ct.startsWith('image/') ||
    ct.startsWith('audio/') ||
    ct.startsWith('video/') ||
    ct.startsWith('font/') ||
    ct === 'application/pdf' ||
    ct === 'application/octet-stream' ||
    ct === 'application/zip' ||
    ct === 'application/gzip' ||
    ct === 'application/x-tar' ||
    ct === 'application/wasm' ||
    ct.startsWith('application/vnd.')
  ) {
    return true;
  }
  const cd = contentDisposition.toLowerCase();
  if (
    cd.includes('attachment') &&
    !ct.startsWith('text/') &&
    !ct.includes('json') &&
    !ct.includes('xml')
  ) {
    return true;
  }
  return false;
}

export function parseContentDispositionFileName(header: string): string | undefined {
  if (!header) return undefined;
  const utf8Match = /filename\*\s*=\s*UTF-8''([^;\r\n]+)/iu.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim()).replace(/[\\/\r\n]+/gu, '_');
    } catch {
      return utf8Match[1].trim().replace(/[\\/\r\n]+/gu, '_');
    }
  }
  const quotedMatch = /filename\s*=\s*"([^"\r\n]+)"/iu.exec(header);
  if (quotedMatch?.[1]) {
    return quotedMatch[1].trim().replace(/[\\/\r\n]+/gu, '_');
  }
  const plainMatch = /filename\s*=\s*([^;\s\r\n]+)/iu.exec(header);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim().replace(/[\\/\r\n]+/gu, '_');
  }
  return undefined;
}

export async function readBodyCapped(
  response: Response,
  maxBytes: number,
  asBinary = false,
): Promise<{ text: string; bytes: Buffer; sizeBytes: number; truncated: boolean }> {
  if (!response.body) {
    const ab = await response.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length <= maxBytes) {
      return {
        text: asBinary ? '' : buf.toString('utf8'),
        bytes: buf,
        sizeBytes: buf.length,
        truncated: false,
      };
    }
    const sliced = buf.subarray(0, maxBytes);
    return {
      text: asBinary ? '' : sliced.toString('utf8').replace(/\uFFFD+$/u, ''),
      bytes: sliced,
      sizeBytes: buf.length,
      truncated: true,
    };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let keptBytes = 0;
  let totalBytes = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (keptBytes < maxBytes) {
        const remaining = maxBytes - keptBytes;
        if (value.byteLength <= remaining) {
          chunks.push(value);
          keptBytes += value.byteLength;
        } else {
          chunks.push(value.subarray(0, remaining));
          keptBytes += remaining;
          truncated = true;
          await reader.cancel().catch(() => undefined);
          break;
        }
      } else {
        truncated = true;
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }

  const merged = Buffer.concat(chunks);
  const text = asBinary ? '' : merged.toString('utf8').replace(/\uFFFD+$/u, '');
  return { text, bytes: merged, sizeBytes: totalBytes, truncated };
}

export function resolveTargetResponseSchema(
  endpoint: ApiEndpoint,
  actualStatus: number,
): { schema: Record<string, unknown>; statusCode?: string } | null {
  const responses = endpoint.docMeta?.responses ?? [];
  const expected = endpoint.expectedResponseStatus?.trim();
  if (expected && expected !== 'auto') {
    const exactExpected = responses.find((r) => r.statusCode === expected && r.schema);
    if (exactExpected?.schema) {
      return { schema: exactExpected.schema, statusCode: exactExpected.statusCode };
    }
  }
  const exactActual = responses.find((r) => r.statusCode === String(actualStatus) && r.schema);
  if (exactActual?.schema) {
    return { schema: exactActual.schema, statusCode: exactActual.statusCode };
  }
  const defaultResp = responses.find((r) => r.statusCode.toLowerCase() === 'default' && r.schema);
  if (defaultResp?.schema) {
    return { schema: defaultResp.schema, statusCode: defaultResp.statusCode };
  }
  if (endpoint.responseSchema) {
    return {
      schema: endpoint.responseSchema,
      ...(expected && expected !== 'auto' ? {} : { statusCode: String(actualStatus) }),
    };
  }
  return null;
}

export function extractRawSetCookies(res: Response): string[] {
  const headersWithGetSetCookie = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headersWithGetSetCookie.getSetCookie === 'function') {
    const list = headersWithGetSetCookie.getSetCookie();
    if (Array.isArray(list) && list.length > 0) return list;
  }
  const combined = res.headers.get('set-cookie');
  return combined ? splitCombinedSetCookieHeader(combined) : [];
}

export function getManualCookieHeaderKey(headers: Record<string, string>): string | undefined {
  return Object.keys(headers).find((k) => k.toLowerCase() === 'cookie');
}

export function stripSensitiveHeadersForCrossOrigin(
  headers: Readonly<Record<string, string>>,
  customApiKeyHeaderLower: string | null = null,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, val] of Object.entries(headers)) {
    const lower = key.trim().toLowerCase();
    if (
      isSensitiveHeaderName(key) ||
      lower === 'apikey' ||
      lower === 'api_key' ||
      (customApiKeyHeaderLower !== null && lower === customApiKeyHeaderLower)
    ) {
      continue;
    }
    next[key] = val;
  }
  return next;
}

export function buildHistoryEntry(
  endpoint: ApiEndpoint,
  response: HttpResponseRecord,
  secretValues: readonly string[],
): HistoryEntry {
  const assertionsPassed = response.assertions.filter((a) => a.passed).length;
  return {
    id: `hist-${randomUUID().slice(0, 12)}`,
    timestamp: response.timestamp,
    method: endpoint.method,
    url: redactUrl(response.resolvedUrl || endpoint.url, secretValues),
    endpointId: endpoint.id,
    endpointName: endpoint.name,
    status: response.status,
    durationMs: response.durationMs,
    sizeBytes: response.sizeBytes,
    ok: response.ok,
    error: response.error ? redactSecretsInString(response.error, secretValues) : undefined,
    requestSnapshot: {
      method: endpoint.method,
      url: redactUrl(endpoint.url, secretValues),
      headers: redactKeyValueRows(endpoint.headers, 'header', secretValues),
      ...(endpoint.pathParams
        ? { pathParams: redactKeyValueRows(endpoint.pathParams, 'query', secretValues) }
        : {}),
      params: redactKeyValueRows(endpoint.params, 'query', secretValues),
      body: {
        ...endpoint.body,
        content: redactBodyContent(
          endpoint.body.content,
          endpoint.body.mode === 'form-urlencoded'
            ? 'application/x-www-form-urlencoded'
            : endpoint.body.contentType,
          secretValues,
        ).slice(0, 2048),
        formRows: endpoint.body.formRows
          ? redactKeyValueRows(endpoint.body.formRows, 'query', secretValues)
          : undefined,
        formDataRows: endpoint.body.formDataRows
          ? endpoint.body.formDataRows.map((r) => ({
              ...r,
              value:
                r.fieldType === 'text'
                  ? isSensitiveBodyKey(r.key)
                    ? REDACTED_VALUE
                    : redactSecretsInString(r.value, secretValues)
                  : '',
              base64Data: undefined,
            }))
          : undefined,
        binary: endpoint.body.binary
          ? {
              fileName: endpoint.body.binary.fileName,
              mimeType: endpoint.body.binary.mimeType,
              sizeBytes: endpoint.body.binary.sizeBytes,
            }
          : undefined,
        graphql: endpoint.body.graphql
          ? (() => {
              const safe = redactGraphqlBodyConfig(endpoint.body.graphql, secretValues);
              return {
                query: safe.query.slice(0, 2048),
                ...(safe.variables ? { variables: safe.variables.slice(0, 2048) } : {}),
                ...(safe.operationName ? { operationName: safe.operationName.slice(0, 256) } : {}),
              };
            })()
          : undefined,
      },
    },
    responseSummary: {
      status: response.status,
      statusText: response.statusText,
      headers: redactHeadersRecord(response.headers, secretValues),
      bodyPreview: redactSecretsInString(response.body, secretValues).slice(0, 1536),
      assertionsPassed,
      assertionsTotal: response.assertions.length,
      schemaValid: response.schemaValidation?.checked ? response.schemaValidation.valid : undefined,
    },
  };
}

export function buildRedactedResponseForMcp(
  response: HttpResponseRecord,
  secretValues: readonly string[],
): HttpResponseRecord {
  return redactExecutionResponse(response, secretValues);
}
