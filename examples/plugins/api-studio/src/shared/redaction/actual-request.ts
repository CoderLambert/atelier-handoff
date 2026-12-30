/**
 * @file 提供 API Studio 真实请求快照、请求体、执行响应及外发接口对象的脱敏逻辑。
 * @implementation 支持 JSON 递归脱敏、form-urlencoded/半截 JSON 正则兜底及 64 KiB 截断保护。
 * @updated 2026-12-29T23:25:00-08:00
 */
import {
  REDACTED_VALUE,
  type ActualRequestCookie,
  type ActualRequestSnapshot,
  type ApiEndpoint,
  type HttpResponseRecord,
} from '../types.js';
import { redactGraphqlBodyConfig } from '../graphql.js';
import {
  isSensitiveBodyKey,
  redactAssertions,
  redactHeadersRecord,
  redactKeyValuePairs,
  redactKeyValueRows,
  redactSchemaViolations,
  redactSecretsInString,
  redactUrl,
} from './core.js';

const MAX_ACTUAL_REQUEST_BODY_CHARS = 64 * 1024;

export function parseOutboundCookieHeader(cookieHeader: string | undefined): ActualRequestCookie[] {
  if (!cookieHeader || !cookieHeader.trim()) return [];
  const cookies: ActualRequestCookie[] = [];
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    const name = (eq >= 0 ? trimmed.slice(0, eq) : trimmed).trim();
    if (!name) continue;
    cookies.push({
      name,
      value: REDACTED_VALUE,
    });
  }
  return cookies;
}

function redactOutboundJsonValue(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth > 8) return '[Truncated]';
  if (Array.isArray(value)) {
    return value.map((item) => redactOutboundJsonValue(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveBodyKey(k)) {
      out[k] = REDACTED_VALUE;
    } else {
      out[k] = redactOutboundJsonValue(v, depth + 1);
    }
  }
  return out;
}

export function redactBodyContent(
  body: string | undefined,
  contentType: string | undefined,
  secretValues: readonly string[] = [],
): string {
  if (!body) return '';
  return redactActualRequestBody(body, contentType, secretValues).body ?? '';
}

function redactActualRequestBody(
  body: string | undefined,
  contentType: string | undefined,
  secretValues: readonly string[],
): { body?: string; bodyTruncated?: boolean } {
  if (body === undefined) return {};
  let safe = redactSecretsInString(body, secretValues);
  if (contentType && contentType.toLowerCase().includes('application/x-www-form-urlencoded')) {
    safe = redactKeyValuePairs(safe, true);
  } else {
    const trimmed = safe.trim();
    let parsedOk = false;
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(safe) as unknown;
        safe = JSON.stringify(redactOutboundJsonValue(parsed), null, 2);
        parsedOk = true;
      } catch {
        parsedOk = false;
      }
    }
    if (!parsedOk) {
      // Scrub key=value pairs even when Content-Type is omitted or custom
      safe = safe.replace(
        /(^|[&\s])([a-zA-Z0-9_.-]+)=([^&\s]+)/gu,
        (full, prefix: string, key: string) =>
          isSensitiveBodyKey(key) ? `${prefix}${key}=${REDACTED_VALUE}` : full,
      );
      // Scrub quoted JSON string values in malformed/partial JSON
      safe = safe.replace(
        /"([a-zA-Z0-9_.-]+)"(\s*:\s*)"((?:\\.|[^"\\])*)"/gu,
        (full, key: string, sep: string) =>
          isSensitiveBodyKey(key) ? `"${key}"${sep}"${REDACTED_VALUE}"` : full,
      );
      // Scrub unclosed trailing JSON string values in truncated/malformed JSON
      safe = safe.replace(
        /"([a-zA-Z0-9_.-]+)"(\s*:\s*)"([^"\r\n]*)$/gu,
        (full, key: string, sep: string) =>
          isSensitiveBodyKey(key) ? `"${key}"${sep}"${REDACTED_VALUE}` : full,
      );
    }
  }
  if (safe.length > MAX_ACTUAL_REQUEST_BODY_CHARS) {
    return {
      body: safe.slice(0, MAX_ACTUAL_REQUEST_BODY_CHARS),
      bodyTruncated: true,
    };
  }
  return { body: safe };
}

export function buildRedactedActualRequest(input: {
  method: ApiEndpoint['method'];
  url: string;
  headers: Readonly<Record<string, string>>;
  body?: string;
  secretValues?: readonly string[];
}): ActualRequestSnapshot {
  const secrets = input.secretValues ?? [];
  let cookieHeader: string | undefined;
  let contentType: string | undefined;
  for (const [k, v] of Object.entries(input.headers)) {
    const lower = k.toLowerCase();
    if (lower === 'cookie') cookieHeader = v;
    if (lower === 'content-type') contentType = v;
  }
  const redactedBody = redactActualRequestBody(input.body, contentType, secrets);
  return {
    method: input.method,
    url: redactUrl(input.url, secrets),
    headers: redactHeadersRecord(input.headers, secrets),
    cookies: parseOutboundCookieHeader(cookieHeader),
    ...(redactedBody.body !== undefined ? { body: redactedBody.body } : {}),
    ...(redactedBody.bodyTruncated ? { bodyTruncated: true } : {}),
  };
}

export function redactActualRequestSnapshot(
  snapshot: ActualRequestSnapshot,
  secretValues: readonly string[] = [],
): ActualRequestSnapshot {
  const contentType = Object.entries(snapshot.headers).find(
    ([k]) => k.toLowerCase() === 'content-type',
  )?.[1];
  const redactedBody = redactActualRequestBody(snapshot.body, contentType, secretValues);
  return {
    method: snapshot.method,
    url: redactUrl(snapshot.url, secretValues),
    headers: redactHeadersRecord(snapshot.headers, secretValues),
    cookies: snapshot.cookies.map((c) => ({
      name: c.name,
      value: REDACTED_VALUE,
    })),
    ...(redactedBody.body !== undefined ? { body: redactedBody.body } : {}),
    ...(snapshot.bodyTruncated || redactedBody.bodyTruncated ? { bodyTruncated: true } : {}),
  };
}

export function redactExecutionResponse(
  response: HttpResponseRecord,
  secretValues: readonly string[] = [],
): HttpResponseRecord {
  return {
    ...response,
    resolvedUrl: redactUrl(response.resolvedUrl, secretValues),
    redactedCurl: response.redactedCurl
      ? redactSecretsInString(response.redactedCurl, secretValues)
      : undefined,
    headers: redactHeadersRecord(response.headers, secretValues),
    body: redactSecretsInString(response.body, secretValues),
    error: response.error ? redactSecretsInString(response.error, secretValues) : undefined,
    assertions: redactAssertions(response.assertions, secretValues),
    schemaValidation: response.schemaValidation
      ? {
          ...response.schemaValidation,
          violations: redactSchemaViolations(response.schemaValidation.violations, secretValues),
        }
      : undefined,
    actualRequest: response.actualRequest
      ? redactActualRequestSnapshot(response.actualRequest, secretValues)
      : undefined,
  };
}

export function redactEndpointForExternal(
  endpoint: ApiEndpoint,
  secretValues: readonly string[] = [],
): ApiEndpoint {
  const auth =
    endpoint.auth.type === 'bearer'
      ? {
          type: 'bearer' as const,
          token: endpoint.auth.token || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : '',
        }
      : endpoint.auth.type === 'basic'
        ? {
            type: 'basic' as const,
            username: endpoint.auth.username,
            password: endpoint.auth.password || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : '',
          }
        : endpoint.auth.type === 'apikey'
          ? {
              ...endpoint.auth,
              value: endpoint.auth.value || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : '',
            }
          : endpoint.auth.type === 'oauth2'
            ? {
                ...endpoint.auth,
                clientSecret:
                  endpoint.auth.clientSecret || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : '',
              }
            : endpoint.auth.type === 'inherit'
              ? { type: 'inherit' as const }
              : { type: 'none' as const };

  return {
    ...endpoint,
    url: redactUrl(endpoint.url, secretValues),
    ...(endpoint.pathParams
      ? { pathParams: redactKeyValueRows(endpoint.pathParams, 'query', secretValues) }
      : {}),
    params: redactKeyValueRows(endpoint.params, 'query', secretValues),
    headers: redactKeyValueRows(endpoint.headers, 'header', secretValues),
    auth,
    body: {
      ...endpoint.body,
      content: redactBodyContent(
        endpoint.body.content,
        endpoint.body.mode === 'form-urlencoded'
          ? 'application/x-www-form-urlencoded'
          : endpoint.body.contentType,
        secretValues,
      ),
      formRows: endpoint.body.formRows
        ? redactKeyValueRows(endpoint.body.formRows, 'query', secretValues)
        : undefined,
      formDataRows: endpoint.body.formDataRows
        ? endpoint.body.formDataRows.map((row) => ({
            ...row,
            value:
              row.fieldType === 'text'
                ? isSensitiveBodyKey(row.key)
                  ? REDACTED_VALUE
                  : redactSecretsInString(row.value, secretValues)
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
        ? redactGraphqlBodyConfig(endpoint.body.graphql, secretValues)
        : undefined,
    },
  };
}
