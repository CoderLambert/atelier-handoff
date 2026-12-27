/**
 * @file 提供导出链路共享的脱敏、Schema 转 TS 类型、有效文档参数汇总与标识符/文件名规范化纯函数。
 * @implementation 集中维护敏感凭据收集与打码逻辑，供所有单接口/集合/WS 导出器复用。
 * @updated 2026-12-26T19:35:00-08:00
 */
import {
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
  redactUrl,
} from '../redaction.js';
import { extractGraphqlVariableSecrets, redactGraphqlBodyConfig } from '../graphql.js';
import { syncPathParams } from '../template.js';
import {
  REDACTED_VALUE,
  type ApiEndpoint,
  type EndpointParameterDoc,
  type EndpointResponseDoc,
  type EndpointSecurityDoc,
} from '../types.js';

export type CodeSampleLanguage = 'curl' | 'javascript' | 'python' | 'go' | 'java' | 'rust' | 'php';

export interface RequestCookieItem {
  key: string;
  value: string;
  enabled: boolean;
}

export interface ParsedCookie {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  expires?: string;
  maxAge?: string;
  sameSite?: string;
  httpOnly: boolean;
  secure: boolean;
}

const MAX_TS_DEPTH = 8;
const MAX_TS_PROPS = 80;

export function toPascalIdentifier(raw: string, fallback = 'Api'): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9]+/gu, ' ')
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  if (!cleaned) return fallback;
  return /^\d/u.test(cleaned) ? `${fallback}${cleaned}` : cleaned;
}

export function escapeTsPropKey(key: string): string {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/u.test(key) ? key : JSON.stringify(key);
}

export function schemaToTsType(raw: unknown, indentLevel = 0, visited = new Set<object>()): string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'unknown';
  if (indentLevel > MAX_TS_DEPTH) return 'unknown';
  const schema = raw as Record<string, unknown>;
  if (visited.has(schema)) return 'unknown /* circular */';

  const nextVisited = new Set(visited);
  nextVisited.add(schema);

  const nullable = schema.nullable === true;
  const wrapNullable = (t: string): string =>
    nullable && !/(?:^|\|\s*)null(?:\s*\||$)/u.test(t) ? `(${t}) | null` : t;

  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    const union = schema.enum
      .slice(0, 30)
      .map((v) => JSON.stringify(v))
      .join(' | ');
    return wrapNullable(union);
  }

  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    const parts = (schema.oneOf as unknown[])
      .slice(0, 12)
      .map((s) => schemaToTsType(s, indentLevel + 1, nextVisited));
    return wrapNullable(parts.join(' | '));
  }

  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    const parts = (schema.anyOf as unknown[])
      .slice(0, 12)
      .map((s) => schemaToTsType(s, indentLevel + 1, nextVisited));
    return wrapNullable(parts.join(' | '));
  }

  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    const parts = (schema.allOf as unknown[])
      .slice(0, 12)
      .map((s) => schemaToTsType(s, indentLevel + 1, nextVisited));
    return wrapNullable(parts.join(' & '));
  }

  const rawType = schema.type;
  if (Array.isArray(rawType)) {
    const types = rawType
      .filter((t): t is string => typeof t === 'string')
      .map((t) => schemaToTsType({ ...schema, type: t }, indentLevel, visited));
    return types.length > 0 ? types.join(' | ') : 'unknown';
  }

  if (rawType === 'string') return wrapNullable('string');
  if (rawType === 'number' || rawType === 'integer') return wrapNullable('number');
  if (rawType === 'boolean') return wrapNullable('boolean');
  if (rawType === 'null') return 'null';

  if (rawType === 'array' || schema.items) {
    const itemType = schema.items
      ? schemaToTsType(schema.items, indentLevel + 1, nextVisited)
      : 'unknown';
    const needsParens = itemType.includes(' | ') || itemType.includes(' & ');
    return wrapNullable(needsParens ? `(${itemType})[]` : `${itemType}[]`);
  }

  const props =
    schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
      ? (schema.properties as Record<string, unknown>)
      : null;

  if (props && Object.keys(props).length > 0) {
    const requiredSet = new Set(
      Array.isArray(schema.required)
        ? schema.required.filter((r): r is string => typeof r === 'string')
        : [],
    );
    const pad = '  '.repeat(indentLevel + 1);
    const closePad = '  '.repeat(indentLevel);
    const entries = Object.entries(props).slice(0, MAX_TS_PROPS);
    const lines = entries.map(([k, v]) => {
      const opt = requiredSet.has(k) ? '' : '?';
      const tsType = schemaToTsType(v, indentLevel + 1, nextVisited);
      return `${pad}${escapeTsPropKey(k)}${opt}: ${tsType};`;
    });
    if (Object.keys(props).length > MAX_TS_PROPS) {
      lines.push(`${pad}// ... +${Object.keys(props).length - MAX_TS_PROPS} more properties`);
    }
    return wrapNullable(`{\n${lines.join('\n')}\n${closePad}}`);
  }

  if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
    const valType = schemaToTsType(schema.additionalProperties, indentLevel + 1, nextVisited);
    return wrapNullable(`Record<string, ${valType}>`);
  }

  if (rawType === 'object') return wrapNullable('Record<string, unknown>');
  return 'unknown';
}

export function mapParamTsType(typeStr: string): string {
  const lower = typeStr.toLowerCase();
  if (lower === 'integer' || lower === 'number') return 'number';
  if (lower === 'boolean') return 'boolean';
  if (lower.startsWith('array<') && lower.endsWith('>')) {
    return `${mapParamTsType(lower.slice(6, -1))}[]`;
  }
  return 'string';
}

export function isTemplatePlaceholder(value: string): boolean {
  return /^\s*\{\{[^{}]+\}\}\s*$/u.test(value);
}

export function pushSecretIfLiteral(secrets: string[], value: string | undefined): void {
  if (!value) return;
  const trimmed = value.trim();
  if (!trimmed || isTemplatePlaceholder(trimmed)) return;
  secrets.push(trimmed);
  const stripped = trimmed.replace(/^(?:Bearer|Basic)\s+/iu, '').trim();
  if (stripped && stripped !== trimmed && !isTemplatePlaceholder(stripped)) {
    secrets.push(stripped);
  }
}

export function collectEndpointSecrets(ep: ApiEndpoint): string[] {
  const secrets: string[] = [];
  if (ep.auth.type === 'bearer') pushSecretIfLiteral(secrets, ep.auth.token);
  if (ep.auth.type === 'basic') pushSecretIfLiteral(secrets, ep.auth.password);
  if (ep.auth.type === 'apikey') pushSecretIfLiteral(secrets, ep.auth.value);
  for (const row of ep.headers) {
    if (isSensitiveHeaderName(row.key)) pushSecretIfLiteral(secrets, row.value);
  }
  for (const row of ep.pathParams ?? []) {
    if (isSensitiveQueryKey(row.key)) pushSecretIfLiteral(secrets, row.value);
  }
  for (const row of ep.params) {
    if (isSensitiveQueryKey(row.key)) pushSecretIfLiteral(secrets, row.value);
  }
  if (Array.isArray(ep.body?.formRows)) {
    for (const row of ep.body.formRows) {
      if (isSensitiveQueryKey(row.key) || isSensitiveHeaderName(row.key)) {
        pushSecretIfLiteral(secrets, row.value);
      }
    }
  }
  if (ep.body?.graphql?.variables) {
    for (const val of extractGraphqlVariableSecrets(ep.body.graphql.variables)) {
      pushSecretIfLiteral(secrets, val);
    }
  }
  return secrets;
}

export function redactQueryLikePairs(segment: string): string {
  return segment
    .split('&')
    .map((pair) => {
      const eqIdx = pair.indexOf('=');
      if (eqIdx < 0) return pair;
      const k = pair.slice(0, eqIdx);
      let decodedKey = k;
      try {
        decodedKey = decodeURIComponent(k);
      } catch {
        /* keep raw key */
      }
      return isSensitiveQueryKey(decodedKey) ? `${k}=${REDACTED_VALUE}` : pair;
    })
    .join('&');
}

export function redactEndpointUrl(ep: ApiEndpoint): string {
  const raw = ep.url || '/';
  const secrets = collectEndpointSecrets(ep);
  let clean = redactUrl(raw, secrets).replace(/%7B/giu, '{').replace(/%7D/giu, '}');
  // Redact userinfo password even on template URLs where new URL() threw
  clean = clean.replace(
    /^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/@\s:]+):([^@\/\s]+)@/u,
    `$1:${REDACTED_VALUE}@`,
  );
  // Split off fragment (#...) first so query parsing doesn't swallow hash and fragment secrets are also redacted
  const hashIdx = clean.indexOf('#');
  let hashPart = '';
  if (hashIdx >= 0) {
    hashPart = `#${redactQueryLikePairs(clean.slice(hashIdx + 1))}`;
    clean = clean.slice(0, hashIdx);
  }
  // Handle template URLs (e.g. {{baseUrl}}/items?api_key=secret) where new URL() threw
  const qIdx = clean.indexOf('?');
  if (qIdx >= 0) {
    const base = clean.slice(0, qIdx);
    const query = clean.slice(qIdx + 1);
    clean = `${base}?${redactQueryLikePairs(query)}`;
  }
  return `${clean}${hashPart}`;
}

export function redactJsonValue(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth > 8) return '[Truncated]';
  if (Array.isArray(value)) return value.map((item) => redactJsonValue(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveHeaderName(k) || isSensitiveQueryKey(k)) {
      out[k] = typeof v === 'string' && isTemplatePlaceholder(v) ? v : REDACTED_VALUE;
    } else {
      out[k] = redactJsonValue(v, depth + 1);
    }
  }
  return out;
}

export function redactBodyContent(raw: string, ep: ApiEndpoint): string {
  let clean = redactSecretsInString(raw, collectEndpointSecrets(ep));
  try {
    const parsed = JSON.parse(clean) as unknown;
    return JSON.stringify(redactJsonValue(parsed), null, 2);
  } catch {
    clean = clean.replace(
      /(^|[&\s])([a-zA-Z0-9_-]+)=([^&\s]+)/gu,
      (full, prefix: string, key: string) =>
        isSensitiveQueryKey(key) || isSensitiveHeaderName(key)
          ? `${prefix}${key}=${REDACTED_VALUE}`
          : full,
    );
    clean = clean.replace(
      /"([a-zA-Z0-9_-]+)"(\s*:\s*)"((?:\\.|[^"\\])*)"/gu,
      (full, key: string, sep: string) =>
        isSensitiveQueryKey(key) || isSensitiveHeaderName(key)
          ? `"${key}"${sep}"${REDACTED_VALUE}"`
          : full,
    );
    return clean;
  }
}

export function getEffectiveParams(ep: ApiEndpoint): EndpointParameterDoc[] {
  if (ep.docMeta?.parameters && ep.docMeta.parameters.length > 0) {
    return ep.docMeta.parameters;
  }
  const out: EndpointParameterDoc[] = [];
  for (const row of syncPathParams(ep.url, ep.pathParams)) {
    if (!row.enabled || !row.key.trim()) continue;
    out.push({
      name: row.key.trim(),
      in: 'path',
      required: true,
      type: 'string',
      description: row.description,
      example: isSensitiveQueryKey(row.key)
        ? isTemplatePlaceholder(row.value)
          ? row.value
          : undefined
        : row.value || undefined,
    });
  }
  for (const row of ep.params) {
    if (!row.enabled || !row.key.trim()) continue;
    out.push({
      name: row.key.trim(),
      in: 'query',
      required: Boolean(row.required),
      type: 'string',
      description: row.description,
      example: isSensitiveQueryKey(row.key)
        ? isTemplatePlaceholder(row.value)
          ? row.value
          : undefined
        : row.value || undefined,
    });
  }
  for (const row of ep.headers) {
    if (!row.enabled || !row.key.trim()) continue;
    out.push({
      name: row.key.trim(),
      in: 'header',
      required: Boolean(row.required),
      type: 'string',
      description: row.description,
      example: isSensitiveHeaderName(row.key)
        ? isTemplatePlaceholder(row.value)
          ? row.value
          : '***REDACTED***'
        : row.value || undefined,
    });
  }
  return out;
}

export function getEffectiveResponses(ep: ApiEndpoint): EndpointResponseDoc[] {
  if (ep.docMeta?.responses && ep.docMeta.responses.length > 0) {
    return ep.docMeta.responses;
  }
  if (ep.responseSchema) {
    return [
      {
        statusCode: '200',
        description: 'OK',
        contentType: 'application/json',
        schema: ep.responseSchema,
      },
    ];
  }
  return [];
}

export function getEffectiveSecurity(ep: ApiEndpoint): EndpointSecurityDoc[] {
  if (ep.docMeta?.security && ep.docMeta.security.length > 0) {
    return ep.docMeta.security;
  }
  if (ep.auth.type === 'bearer') {
    return [
      {
        name: 'BearerAuth',
        type: 'http',
        scheme: 'bearer',
        in: 'header',
        paramName: 'Authorization',
      },
    ];
  }
  if (ep.auth.type === 'basic') {
    return [
      {
        name: 'BasicAuth',
        type: 'http',
        scheme: 'basic',
        in: 'header',
        paramName: 'Authorization',
      },
    ];
  }
  if (ep.auth.type === 'apikey') {
    return [
      { name: 'ApiKeyAuth', type: 'apiKey', in: ep.auth.in, paramName: ep.auth.key || 'X-API-Key' },
    ];
  }
  return [];
}

export function safeJsonStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  try {
    return JSON.stringify(
      value,
      (_key, val: unknown) => {
        if (val && typeof val === 'object') {
          if (seen.has(val)) return '[Circular]';
          seen.add(val);
        }
        return val;
      },
      2,
    );
  } catch {
    return '{}';
  }
}

export function redactEndpointBodyConfig(ep: ApiEndpoint): ApiEndpoint['body'] {
  if (!ep.body || ep.body.mode === 'none') return ep.body;
  const secrets = collectEndpointSecrets(ep);
  const safeContent = (ep.body.content ?? '').trim()
    ? redactBodyContent(ep.body.content, ep)
    : ep.body.content;
  const safeFormRows = Array.isArray(ep.body.formRows)
    ? ep.body.formRows.map((row) => ({
        ...row,
        value:
          isSensitiveQueryKey(row.key) || isSensitiveHeaderName(row.key)
            ? isTemplatePlaceholder(row.value)
              ? row.value
              : REDACTED_VALUE
            : redactSecretsInString(row.value, secrets),
      }))
    : ep.body.formRows;
  const safeGraphql = ep.body.graphql
    ? redactGraphqlBodyConfig(ep.body.graphql, secrets)
    : ep.body.graphql;
  return {
    ...ep.body,
    content: safeContent,
    ...(safeFormRows !== undefined ? { formRows: safeFormRows } : {}),
    ...(safeGraphql !== undefined ? { graphql: safeGraphql } : {}),
  };
}

export function slugifyDownloadName(raw: string, fallback: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 60) || fallback
  );
}

export function toCamelIdentifier(raw: string, fallback = 'callEndpoint'): string {
  const pascal = toPascalIdentifier(raw, fallback);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

/**
 * Generates a zero-dependency, strongly-typed TypeScript Fetch SDK client for an entire collection.
 * All secrets are scrubbed and all string literals are JSON-escaped.
 */
