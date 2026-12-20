/**
 * @file 提供接口文档导出（Markdown / OpenAPI 3.0 片段 / TypeScript 类型 / 脱敏 cURL / AI 契约提示词）、Set-Cookie 解析与响应下载文件名生成纯函数。
 * @implementation 所有导出均严格剥离或打码敏感凭据（Bearer/Basic/API Key/敏感 Header），TypeScript 类型生成具备循环引用与深度保护，Set-Cookie 解析避免误切 Expires 日期中的逗号。
 * @updated 2026-12-19T04:45:00-08:00
 */
import {
  buildRedactedCurl,
  isSensitiveEnvKey,
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
  redactUrl,
} from './redaction.js';
import { buildRedactedGraphqlPayload, extractGraphqlVariableSecrets, redactGraphqlBodyConfig } from './graphql.js';
import { applyPathParamsToUrl, syncPathParams } from './template.js';
import { REDACTED_VALUE } from './types.js';
import type {
  ApiCollection,
  ApiEndpoint,
  ApiEnvironment,
  ApiServerSpec,
  CollectionRunSummary,
  EndpointParameterDoc,
  EndpointResponseDoc,
  EndpointSecurityDoc,
  WsFrameRecord,
  WsSavedSession,
  WsSessionState,
} from './types.js';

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

function toPascalIdentifier(raw: string, fallback = 'Api'): string {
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

function escapeTsPropKey(key: string): string {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/u.test(key) ? key : JSON.stringify(key);
}

function schemaToTsType(
  raw: unknown,
  indentLevel = 0,
  visited = new Set<object>(),
): string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'unknown';
  if (indentLevel > MAX_TS_DEPTH) return 'unknown';
  const schema = raw as Record<string, unknown>;
  if (visited.has(schema)) return 'unknown /* circular */';

  const nextVisited = new Set(visited);
  nextVisited.add(schema);

  const nullable = schema.nullable === true;
  const wrapNullable = (t: string): string => (nullable && !/(?:^|\|\s*)null(?:\s*\||$)/u.test(t) ? `(${t}) | null` : t);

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

function mapParamTsType(typeStr: string): string {
  const lower = typeStr.toLowerCase();
  if (lower === 'integer' || lower === 'number') return 'number';
  if (lower === 'boolean') return 'boolean';
  if (lower.startsWith('array<') && lower.endsWith('>')) {
    return `${mapParamTsType(lower.slice(6, -1))}[]`;
  }
  return 'string';
}

function isTemplatePlaceholder(value: string): boolean {
  return /^\s*\{\{[^{}]+\}\}\s*$/u.test(value);
}

function pushSecretIfLiteral(secrets: string[], value: string | undefined): void {
  if (!value) return;
  const trimmed = value.trim();
  if (!trimmed || isTemplatePlaceholder(trimmed)) return;
  secrets.push(trimmed);
  const stripped = trimmed.replace(/^(?:Bearer|Basic)\s+/iu, '').trim();
  if (stripped && stripped !== trimmed && !isTemplatePlaceholder(stripped)) {
    secrets.push(stripped);
  }
}

function collectEndpointSecrets(ep: ApiEndpoint): string[] {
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

function redactQueryLikePairs(segment: string): string {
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

function redactEndpointUrl(ep: ApiEndpoint): string {
  const raw = ep.url || '/';
  const secrets = collectEndpointSecrets(ep);
  let clean = redactUrl(raw, secrets).replace(/%7B/giu, '{').replace(/%7D/giu, '}');
  // Redact userinfo password even on template URLs where new URL() threw
  clean = clean.replace(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/@\s:]+):([^@\/\s]+)@/u, `$1:${REDACTED_VALUE}@`);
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

function redactJsonValue(value: unknown, depth = 0): unknown {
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

function redactBodyContent(raw: string, ep: ApiEndpoint): string {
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

function getEffectiveParams(ep: ApiEndpoint): EndpointParameterDoc[] {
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
      example: isSensitiveQueryKey(row.key) ? (isTemplatePlaceholder(row.value) ? row.value : undefined) : row.value || undefined,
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
      example: isSensitiveQueryKey(row.key) ? (isTemplatePlaceholder(row.value) ? row.value : undefined) : row.value || undefined,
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
      example: isSensitiveHeaderName(row.key) ? (isTemplatePlaceholder(row.value) ? row.value : '***REDACTED***') : row.value || undefined,
    });
  }
  return out;
}

function getEffectiveResponses(ep: ApiEndpoint): EndpointResponseDoc[] {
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

function getEffectiveSecurity(ep: ApiEndpoint): EndpointSecurityDoc[] {
  if (ep.docMeta?.security && ep.docMeta.security.length > 0) {
    return ep.docMeta.security;
  }
  if (ep.auth.type === 'bearer') {
    return [{ name: 'BearerAuth', type: 'http', scheme: 'bearer', in: 'header', paramName: 'Authorization' }];
  }
  if (ep.auth.type === 'basic') {
    return [{ name: 'BasicAuth', type: 'http', scheme: 'basic', in: 'header', paramName: 'Authorization' }];
  }
  if (ep.auth.type === 'apikey') {
    return [{ name: 'ApiKeyAuth', type: 'apiKey', in: ep.auth.in, paramName: ep.auth.key || 'X-API-Key' }];
  }
  return [];
}

function safeJsonStringify(value: unknown): string {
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

export function exportEndpointAsTypeScript(ep: ApiEndpoint): string {
  const baseName = toPascalIdentifier(ep.source?.operationId || ep.name || 'Endpoint', 'Endpoint');
  const blocks: string[] = [];

  const params = getEffectiveParams(ep).filter((p) => p.in === 'path' || p.in === 'query');
  if (params.length > 0) {
    const lines = params.map((p) => {
      const opt = p.required ? '' : '?';
      const tsType =
        p.enum && p.enum.length > 0
          ? p.enum.map((v) => JSON.stringify(v)).join(' | ')
          : mapParamTsType(p.type);
      return `  ${escapeTsPropKey(p.name)}${opt}: ${tsType};`;
    });
    blocks.push(`export interface ${baseName}Params {\n${lines.join('\n')}\n}`);
  }

  if (ep.requestSchema) {
    blocks.push(`export type ${baseName}Request = ${schemaToTsType(ep.requestSchema, 0)};`);
  }

  const responses = getEffectiveResponses(ep);
  const primaryResp =
    responses.find((r) => /^2\d\d$/u.test(r.statusCode) && r.schema) ??
    responses.find((r) => r.schema);
  const respSchema = primaryResp?.schema ?? ep.responseSchema;
  if (respSchema) {
    blocks.push(`export type ${baseName}Response = ${schemaToTsType(respSchema, 0)};`);
  }

  if (blocks.length === 0) {
    return `// ${ep.method} ${redactEndpointUrl(ep)}\nexport type ${baseName}Response = unknown;\n`;
  }

  return `// Generated from ${ep.method} ${redactEndpointUrl(ep)}\n${blocks.join('\n\n')}\n`;
}

export function exportEndpointAsMarkdown(ep: ApiEndpoint, locale: 'zh' | 'en' = 'zh'): string {
  const isZh = locale === 'zh';
  const lines: string[] = [];
  const secrets = collectEndpointSecrets(ep);
  const safeUrl = redactEndpointUrl(ep);
  lines.push(`# ${ep.name || `${ep.method} ${safeUrl}`}`);
  lines.push('');
  lines.push(`\`${ep.method}\` \`${safeUrl}\``);
  if (ep.docMeta?.deprecated) {
    lines.push('');
    lines.push(`> **${isZh ? '已弃用 (Deprecated)' : 'Deprecated'}**`);
  }
  if (ep.description) {
    lines.push('');
    lines.push(redactSecretsInString(ep.description, secrets));
  }

  const security = getEffectiveSecurity(ep);
  if (security.length > 0) {
    lines.push('');
    lines.push(`## ${isZh ? '鉴权' : 'Authorization'}`);
    for (const sec of security) {
      const detail =
        sec.type === 'http' && sec.scheme === 'bearer'
          ? 'Header `Authorization: Bearer <token>`'
          : sec.type === 'http' && sec.scheme === 'basic'
            ? 'Header `Authorization: Basic <credentials>`'
            : sec.type === 'apiKey'
              ? `${sec.in ?? 'header'} \`${sec.paramName ?? 'X-API-Key'}\``
              : sec.type;
      lines.push(`- **${sec.name}**: ${detail}${sec.description ? ` — ${sec.description}` : ''}`);
    }
  }

  const params = getEffectiveParams(ep);
  if (params.length > 0) {
    lines.push('');
    lines.push(`## ${isZh ? '请求参数' : 'Request Parameters'}`);
    lines.push('');
    lines.push(
      isZh
        ? '| 名称 | 位置 | 类型 | 必需 | 说明 |'
        : '| Name | In | Type | Required | Description |',
    );
    lines.push('| --- | --- | --- | --- | --- |');
    for (const p of params) {
      const typeLabel = p.format ? `${p.type} <${p.format}>` : p.type;
      const reqLabel = p.required ? (isZh ? '是' : 'Yes') : isZh ? '否' : 'No';
      const desc = (p.description ?? '').replace(/\|/gu, '\\|').replace(/\r?\n/gu, ' ');
      lines.push(`| \`${p.name}\` | ${p.in} | \`${typeLabel}\` | ${reqLabel} | ${desc} |`);
    }
  }

  if (ep.requestSchema) {
    lines.push('');
    lines.push(
      `## ${isZh ? '请求体' : 'Request Body'} (${ep.docMeta?.requestBodyContentType || 'application/json'})`,
    );
    lines.push('');
    lines.push('```json');
    lines.push(safeJsonStringify(ep.requestSchema));
    lines.push('```');
  } else if (ep.body && ep.body.mode === 'graphql') {
    const secrets = collectEndpointSecrets(ep);
    const safeGql = buildRedactedGraphqlPayload(ep.body.graphql, ep.body.content, secrets);
    lines.push('');
    lines.push(`## ${isZh ? '请求体' : 'Request Body'} (application/json — GraphQL)`);
    lines.push('');
    lines.push('```json');
    try {
      lines.push(safeJsonStringify(JSON.parse(safeGql)));
    } catch {
      lines.push(safeGql);
    }
    lines.push('```');
  } else if (ep.body && ep.body.mode !== 'none' && (ep.body.content ?? '').trim()) {
    lines.push('');
    lines.push(`## ${isZh ? '请求体' : 'Request Body'}`);
    lines.push('');
    lines.push(`\`\`\`${ep.body.mode === 'json' ? 'json' : 'text'}`);
    lines.push(redactBodyContent((ep.body.content ?? '').trim(), ep));
    lines.push('```');
  }

  const responses = getEffectiveResponses(ep);
  if (responses.length > 0) {
    lines.push('');
    lines.push(`## ${isZh ? '返回响应' : 'Responses'}`);
    for (const resp of responses) {
      lines.push('');
      lines.push(
        `### ${resp.statusCode}${resp.description ? ` — ${resp.description}` : ''}${resp.contentType ? ` (\`${resp.contentType}\`)` : ''}`,
      );
      if (resp.schema) {
        lines.push('');
        lines.push('```json');
        lines.push(safeJsonStringify(resp.schema));
        lines.push('```');
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

export function exportEndpointAsOpenApiSnippet(ep: ApiEndpoint): string {
  let serverUrl: string | undefined;
  let pathStr = ep.url || '/';
  try {
    const parsed = new URL(ep.url);
    serverUrl = parsed.origin;
    pathStr = (parsed.pathname || '/').replace(/%7B/giu, '{').replace(/%7D/giu, '}');
  } catch {
    const cleanTemplate = redactEndpointUrl(ep);
    const noQuery = (cleanTemplate.split('#')[0] ?? cleanTemplate).split('?')[0] ?? cleanTemplate;
    const match = noQuery.match(/^(\{\{[^}]+\}\})(\/.*)$/u);
    if (match) {
      serverUrl = match[1];
      pathStr = match[2] || '/';
    } else {
      pathStr = noQuery.startsWith('/') ? noQuery : `/${noQuery}`;
    }
  }

  const params = getEffectiveParams(ep).map((p) => ({
    name: p.name,
    in: p.in,
    required: p.required,
    ...(p.description ? { description: p.description } : {}),
    schema: {
      type: p.type.startsWith('array<') ? 'array' : p.type,
      ...(p.format ? { format: p.format } : {}),
      ...(p.enum ? { enum: p.enum } : {}),
      ...(p.defaultValue !== undefined ? { default: p.defaultValue } : {}),
    },
  }));

  const responsesObj: Record<string, unknown> = {};
  const responses = getEffectiveResponses(ep);
  if (responses.length > 0) {
    for (const r of responses) {
      responsesObj[r.statusCode] = {
        description: r.description || 'Response',
        ...(r.schema
          ? {
              content: {
                [r.contentType || 'application/json']: {
                  schema: r.schema,
                },
              },
            }
          : {}),
      };
    }
  } else {
    responsesObj['200'] = { description: 'OK' };
  }

  const snippetSecrets = collectEndpointSecrets(ep);
  const operation: Record<string, unknown> = {
    summary: ep.name,
    ...(ep.description ? { description: redactSecretsInString(ep.description, snippetSecrets) } : {}),
    ...(ep.source?.operationId ? { operationId: ep.source.operationId } : {}),
    ...(ep.docMeta?.tags?.length ? { tags: ep.docMeta.tags } : {}),
    ...(ep.docMeta?.deprecated ? { deprecated: true } : {}),
    ...(params.length > 0 ? { parameters: params } : {}),
    ...(ep.requestSchema
      ? {
          requestBody: {
            ...(ep.docMeta?.requestBodyRequired ? { required: true } : {}),
            ...(ep.docMeta?.requestBodyDescription
              ? { description: ep.docMeta.requestBodyDescription }
              : {}),
            content: {
              [ep.docMeta?.requestBodyContentType || 'application/json']: {
                schema: ep.requestSchema,
              },
            },
          },
        }
      : ep.body?.mode === 'graphql'
        ? (() => {
            const secrets = collectEndpointSecrets(ep);
            const safeGql = buildRedactedGraphqlPayload(ep.body.graphql, ep.body.content, secrets);
            let exampleVal: unknown = safeGql;
            try {
              exampleVal = JSON.parse(safeGql);
            } catch {
              /* keep string */
            }
            return {
              requestBody: {
                content: {
                  'application/json': {
                    example: exampleVal,
                  },
                },
              },
            };
          })()
        : {}),
    responses: responsesObj,
  };

  const snippet = {
    openapi: '3.0.3',
    info: {
      title: ep.name || 'API Endpoint',
      version: '1.0.0',
    },
    ...(serverUrl ? { servers: [{ url: serverUrl }] } : {}),
    paths: {
      [pathStr]: {
        [ep.method.toLowerCase()]: operation,
      },
    },
  };

  return `${safeJsonStringify(snippet)}\n`;
}

function redactEndpointBodyConfig(ep: ApiEndpoint): ApiEndpoint['body'] {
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

export function buildEndpointCurl(ep: ApiEndpoint): string {
  const effectivePathParams = syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters);
  const secretsForPath = collectEndpointSecrets(ep);
  const safeUrl = applyPathParamsToUrl(
    redactEndpointUrl(ep),
    effectivePathParams.map((row) => ({
      ...row,
      value: isSensitiveQueryKey(row.key)
        ? isTemplatePlaceholder(row.value)
          ? row.value
          : REDACTED_VALUE
        : redactSecretsInString(row.value, secretsForPath),
    })),
  );
  const secrets = collectEndpointSecrets(ep);
  const safeBody = redactEndpointBodyConfig(ep);
  return buildRedactedCurl({ ...ep, url: safeUrl, body: safeBody }, safeUrl, secrets);
}

export function buildEndpointAiPrompt(ep: ApiEndpoint, locale: 'zh' | 'en' = 'zh'): string {
  const md = exportEndpointAsMarkdown(ep, locale).trim();
  const ts = exportEndpointAsTypeScript(ep).trim();
  if (locale === 'zh') {
    return [
      '请基于以下 API 接口契约帮我生成调用代码或协助联调：',
      '',
      md,
      '',
      '### TypeScript 类型参考',
      '```ts',
      ts,
      '```',
    ].join('\n');
  }
  return [
    'Use the following API endpoint contract to help me implement or integrate this call:',
    '',
    md,
    '',
    '### TypeScript Types',
    '```ts',
    ts,
    '```',
  ].join('\n');
}

/**
 * Splits a combined Set-Cookie header string without splitting on commas inside `Expires=Wed, 21 Oct 2015 ...`.
 */
function splitSetCookieHeader(raw: string): string[] {
  const out: string[] = [];
  let start = 0;
  let inExpires = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\n') {
      const part = raw.slice(start, i).trim();
      if (part) out.push(part);
      start = i + 1;
      inExpires = false;
      continue;
    }
    if (ch === ';') {
      inExpires = false;
      const tail = raw.slice(i + 1).trimStart().toLowerCase();
      if (tail.startsWith('expires=')) {
        inExpires = true;
      }
      continue;
    }
    if (ch === ',') {
      if (inExpires) {
        // Skip the single comma inside HTTP-date (e.g. "Wed, 21 Oct 2026 07:28:00 GMT")
        // and immediately clear inExpires so a subsequent ", next=val" cookie still splits.
        inExpires = false;
        continue;
      }
      // Only treat comma as cookie delimiter when the next token looks like `name=value`
      const rest = raw.slice(i + 1).trimStart();
      if (/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+=/u.test(rest)) {
        const part = raw.slice(start, i).trim();
        if (part) out.push(part);
        start = i + 1;
      }
    }
  }
  const last = raw.slice(start).trim();
  if (last) out.push(last);
  return out;
}

export function parseSetCookieHeaders(headers: Record<string, string>): ParsedCookie[] {
  const rawValues: string[] = [];
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'set-cookie' && v.trim()) {
      rawValues.push(...splitSetCookieHeader(v));
    }
  }
  const cookies: ParsedCookie[] = [];
  for (const line of rawValues) {
    const parts = line.split(';').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) continue;
    const first = parts[0]!;
    const eqIdx = first.indexOf('=');
    if (eqIdx <= 0) continue;

    const cookie: ParsedCookie = {
      name: first.slice(0, eqIdx).trim(),
      value: first.slice(eqIdx + 1).trim(),
      httpOnly: false,
      secure: false,
    };

    for (let i = 1; i < parts.length; i++) {
      const attr = parts[i]!;
      const attrEq = attr.indexOf('=');
      const attrName = (attrEq >= 0 ? attr.slice(0, attrEq) : attr).trim().toLowerCase();
      const attrVal = attrEq >= 0 ? attr.slice(attrEq + 1).trim() : '';
      if (attrName === 'domain') cookie.domain = attrVal;
      else if (attrName === 'path') cookie.path = attrVal;
      else if (attrName === 'expires') cookie.expires = attrVal;
      else if (attrName === 'max-age') cookie.maxAge = attrVal;
      else if (attrName === 'samesite') cookie.sameSite = attrVal;
      else if (attrName === 'httponly') cookie.httpOnly = true;
      else if (attrName === 'secure') cookie.secure = true;
    }
    cookies.push(cookie);
  }
  return cookies;
}

export function buildResponseDownloadFilename(endpointName: string, contentType: string): string {
  const slug =
    endpointName
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 48) || 'response';
  const lowerCt = contentType.toLowerCase();
  const ext = lowerCt.includes('json')
    ? 'json'
    : lowerCt.includes('html')
      ? 'html'
      : lowerCt.includes('xml')
        ? 'xml'
        : lowerCt.includes('csv')
          ? 'csv'
          : 'txt';
  return `${slug}.${ext}`;
}

/* ── Multi-Language Code Samples (Strictly Redacted) ── */

function buildSampleRequestUrl(ep: ApiEndpoint): string {
  const effectivePathParams = syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters);
  const secretsForPath = collectEndpointSecrets(ep);
  const urlWithPath = applyPathParamsToUrl(
    redactEndpointUrl(ep),
    effectivePathParams.map((row) => ({
      ...row,
      value: isSensitiveQueryKey(row.key)
        ? isTemplatePlaceholder(row.value)
          ? row.value
          : REDACTED_VALUE
        : redactSecretsInString(row.value, secretsForPath),
    })),
  );
  const full = urlWithPath;
  const hashIdx = full.indexOf('#');
  const base = hashIdx >= 0 ? full.slice(0, hashIdx) : full;
  const hashPart = hashIdx >= 0 ? full.slice(hashIdx) : '';
  const secrets = collectEndpointSecrets(ep);
  const existingKeys = new Set<string>();
  const qIdx = base.indexOf('?');
  if (qIdx >= 0) {
    for (const pair of base.slice(qIdx + 1).split('&')) {
      const eq = pair.indexOf('=');
      const rawKey = eq >= 0 ? pair.slice(0, eq) : pair;
      if (rawKey) {
        try {
          existingKeys.add(decodeURIComponent(rawKey).toLowerCase());
        } catch {
          existingKeys.add(rawKey.toLowerCase());
        }
      }
    }
  }

  const extraPairs: string[] = [];
  for (const row of ep.params) {
    if (!row.enabled || !row.key.trim()) continue;
    const k = row.key.trim();
    if (existingKeys.has(k.toLowerCase())) continue;
    existingKeys.add(k.toLowerCase());
    const val = isSensitiveQueryKey(k)
      ? REDACTED_VALUE
      : redactSecretsInString(row.value, secrets);
    extraPairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(val)}`);
  }

  if (ep.auth.type === 'apikey' && ep.auth.in === 'query') {
    const k = (ep.auth.key || 'api_key').trim();
    if (k && !existingKeys.has(k.toLowerCase())) {
      extraPairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(REDACTED_VALUE)}`);
    }
  }

  if (extraPairs.length === 0) return `${base}${hashPart}`;
  const sep = base.includes('?') ? (base.endsWith('?') || base.endsWith('&') ? '' : '&') : '?';
  return `${base}${sep}${extraPairs.join('&')}${hashPart}`;
}

function buildSampleHeaders(ep: ApiEndpoint, hasBody: boolean): Array<[string, string]> {
  const secrets = collectEndpointSecrets(ep);
  const headers: Array<[string, string]> = [];
  const seenLower = new Set<string>();

  for (const row of ep.headers) {
    if (!row.enabled || !row.key.trim()) continue;
    const key = row.key.trim();
    const lower = key.toLowerCase();
    seenLower.add(lower);
    const val = isSensitiveHeaderName(key)
      ? REDACTED_VALUE
      : redactSecretsInString(row.value, secrets);
    headers.push([key, val]);
  }

  if (ep.auth.type === 'bearer' && !seenLower.has('authorization')) {
    headers.push(['Authorization', `Bearer ${REDACTED_VALUE}`]);
    seenLower.add('authorization');
  } else if (ep.auth.type === 'basic' && !seenLower.has('authorization')) {
    headers.push(['Authorization', `Basic ${REDACTED_VALUE}`]);
    seenLower.add('authorization');
  } else if (ep.auth.type === 'apikey' && ep.auth.in === 'header') {
    const key = (ep.auth.key || 'X-API-Key').trim() || 'X-API-Key';
    if (!seenLower.has(key.toLowerCase())) {
      headers.push([key, REDACTED_VALUE]);
      seenLower.add(key.toLowerCase());
    }
  }

  if (hasBody && !seenLower.has('content-type')) {
    if (ep.body.mode === 'json' || ep.body.mode === 'graphql') {
      headers.push(['Content-Type', 'application/json']);
    } else if (ep.body.mode === 'form-urlencoded') {
      headers.push(['Content-Type', 'application/x-www-form-urlencoded']);
    }
  }

  return headers;
}

function buildRedactedSampleBody(ep: ApiEndpoint): string {
  if (!ep.body || ep.body.mode === 'none') return '';
  if (ep.body.mode === 'graphql') {
    const secrets = collectEndpointSecrets(ep);
    return buildRedactedGraphqlPayload(ep.body.graphql, ep.body.content, secrets);
  }
  if (ep.body.mode === 'form-urlencoded' && Array.isArray(ep.body.formRows) && ep.body.formRows.length > 0) {
    const secrets = collectEndpointSecrets(ep);
    const pairs: string[] = [];
    for (const row of ep.body.formRows) {
      if (!row.enabled || !row.key.trim()) continue;
      const k = row.key.trim();
      const v =
        isSensitiveQueryKey(k) || isSensitiveHeaderName(k)
          ? REDACTED_VALUE
          : redactSecretsInString(row.value, secrets);
      pairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
    }
    return pairs.join('&');
  }
  return (ep.body.content ?? '').trim() ? redactBodyContent(ep.body.content.trim(), ep) : '';
}

export function buildEndpointCodeSample(ep: ApiEndpoint, lang: CodeSampleLanguage): string {
  const url = buildSampleRequestUrl(ep);
  if (lang === 'curl') {
    const secrets = collectEndpointSecrets(ep);
    const safeBody = redactEndpointBodyConfig(ep);
    return buildRedactedCurl({ ...ep, url, body: safeBody }, url, secrets);
  }

  const rawBody = buildRedactedSampleBody(ep);
  const hasBody = rawBody.length > 0 && ep.method !== 'GET' && ep.method !== 'HEAD';
  const headers = buildSampleHeaders(ep, hasBody);

  if (lang === 'javascript') {
    const opts: string[] = [`  method: ${JSON.stringify(ep.method)},`];
    if (headers.length > 0) {
      opts.push('  headers: {');
      for (const [k, v] of headers) {
        opts.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
      }
      opts.push('  },');
    }
    if (hasBody) {
      if (ep.body.mode === 'json' || ep.body.mode === 'graphql') {
        try {
          const parsed = JSON.parse(rawBody) as unknown;
          const indented = JSON.stringify(parsed, null, 2)
            .split('\n')
            .map((line, i) => (i === 0 ? line : `  ${line}`))
            .join('\n');
          opts.push(`  body: JSON.stringify(${indented}),`);
        } catch {
          opts.push(`  body: ${JSON.stringify(rawBody)},`);
        }
      } else {
        opts.push(`  body: ${JSON.stringify(rawBody)},`);
      }
    }
    return [
      `const response = await fetch(${JSON.stringify(url)}, {`,
      ...opts,
      '});',
      'const data = await response.json();',
      'console.log(data);',
    ].join('\n');
  }

  if (lang === 'python') {
    const lines: string[] = ['import requests', '', `url = ${JSON.stringify(url)}`];
    const callArgs: string[] = ['url'];
    if (headers.length > 0) {
      lines.push('headers = {');
      for (const [k, v] of headers) {
        lines.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
      }
      lines.push('}');
      callArgs.push('headers=headers');
    }
    if (hasBody) {
      lines.push(`payload = ${JSON.stringify(rawBody)}`);
      callArgs.push('data=payload');
    }
    lines.push('');
    lines.push(`response = requests.request(${JSON.stringify(ep.method)}, ${callArgs.join(', ')})`);
    lines.push('print(response.status_code, response.text)');
    return lines.join('\n');
  }

  if (lang === 'java') {
    const lines: string[] = [
      'import java.net.URI;',
      'import java.net.http.HttpClient;',
      'import java.net.http.HttpRequest;',
      'import java.net.http.HttpResponse;',
      '',
      'HttpClient client = HttpClient.newHttpClient();',
      'HttpRequest.Builder builder = HttpRequest.newBuilder()',
      `    .uri(URI.create(${JSON.stringify(url)}))`,
    ];
    for (const [k, v] of headers) {
      lines.push(`    .header(${JSON.stringify(k)}, ${JSON.stringify(v)})`);
    }
    if (hasBody) {
      lines.push(
        `    .method(${JSON.stringify(ep.method)}, HttpRequest.BodyPublishers.ofString(${JSON.stringify(rawBody)}));`,
      );
    } else {
      lines.push(`    .method(${JSON.stringify(ep.method)}, HttpRequest.BodyPublishers.noBody());`);
    }
    lines.push('HttpResponse<String> response = client.send(builder.build(), HttpResponse.BodyHandlers.ofString());');
    lines.push('System.out.println(response.statusCode() + " " + response.body());');
    return lines.join('\n');
  }

  if (lang === 'rust') {
    const rustQuote = (s: string): string =>
      `"${s
        .replace(/\\/gu, '\\\\')
        .replace(/"/gu, '\\"')
        .replace(/\r/gu, '\\r')
        .replace(/\n/gu, '\\n')
        .replace(/\t/gu, '\\t')
        .replace(/[\u0000-\u001f\u007f]/gu, (ch) => `\\u{${ch.codePointAt(0)!.toString(16).padStart(4, '0')}}`)}"`;
    const methodUpper = String(ep.method || 'GET').trim().toUpperCase();
    const safeShorthand = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);
    let reqExpr: string;
    if (safeShorthand.has(methodUpper)) {
      reqExpr = `client.${methodUpper.toLowerCase()}(${rustQuote(url)})`;
    } else if (methodUpper === 'OPTIONS') {
      reqExpr = `client.request(reqwest::Method::OPTIONS, ${rustQuote(url)})`;
    } else {
      const safeToken = /^[A-Z0-9!#$%&'*+\-.^_`|~]+$/u.test(methodUpper) ? methodUpper : 'GET';
      reqExpr = `client.request(reqwest::Method::from_bytes(${rustQuote(safeToken)}.as_bytes())?, ${rustQuote(url)})`;
    }
    const lines: string[] = [
      'use reqwest::Client;',
      '',
      '#[tokio::main]',
      'async fn main() -> Result<(), Box<dyn std::error::Error>> {',
      '    let client = Client::new();',
      `    let res = ${reqExpr}`,
    ];
    for (const [k, v] of headers) {
      lines.push(`        .header(${rustQuote(k)}, ${rustQuote(v)})`);
    }
    if (hasBody) {
      lines.push(`        .body(${rustQuote(rawBody)})`);
    }
    lines.push('        .send()');
    lines.push('        .await?;');
    lines.push('    println!("{} {}", res.status(), res.text().await?);');
    lines.push('    Ok(())');
    lines.push('}');
    return lines.join('\n');
  }

  if (lang === 'php') {
    const phpEscape = (s: string) => `'${s.replace(/\\/gu, '\\\\').replace(/'/gu, "\\'")}'`;
    const lines: string[] = [
      '<?php',
      `$ch = curl_init(${phpEscape(url)});`,
      'curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);',
      `curl_setopt($ch, CURLOPT_CUSTOMREQUEST, ${phpEscape(ep.method)});`,
    ];
    if (headers.length > 0) {
      lines.push('curl_setopt($ch, CURLOPT_HTTPHEADER, [');
      for (const [k, v] of headers) {
        lines.push(`    ${phpEscape(`${k}: ${v}`)},`);
      }
      lines.push(']);');
    }
    if (hasBody) {
      lines.push(`curl_setopt($ch, CURLOPT_POSTFIELDS, ${phpEscape(rawBody)});`);
    }
    lines.push('$response = curl_exec($ch);');
    lines.push('$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);');
    lines.push('curl_close($ch);');
    lines.push('echo "$status $response\n";');
    return lines.join('\n');
  }

  // Go (net/http)
  const imports = ['"fmt"', '"io"', '"net/http"'];
  if (hasBody) imports.push('"strings"');
  const lines: string[] = [
    'package main',
    '',
    'import (',
    ...imports.map((imp) => `\t${imp}`),
    ')',
    '',
    'func main() {',
  ];
  if (hasBody) {
    lines.push(`\tpayload := strings.NewReader(${JSON.stringify(rawBody)})`);
    lines.push(`\treq, err := http.NewRequest(${JSON.stringify(ep.method)}, ${JSON.stringify(url)}, payload)`);
  } else {
    lines.push(`\treq, err := http.NewRequest(${JSON.stringify(ep.method)}, ${JSON.stringify(url)}, nil)`);
  }
  lines.push('\tif err != nil {');
  lines.push('\t\tpanic(err)');
  lines.push('\t}');
  for (const [k, v] of headers) {
    lines.push(`\treq.Header.Add(${JSON.stringify(k)}, ${JSON.stringify(v)})`);
  }
  lines.push('\tres, err := http.DefaultClient.Do(req)');
  lines.push('\tif err != nil {');
  lines.push('\t\tpanic(err)');
  lines.push('\t}');
  lines.push('\tdefer res.Body.Close()');
  lines.push('\tbody, _ := io.ReadAll(res.Body)');
  lines.push('\tfmt.Println(res.StatusCode, string(body))');
  lines.push('}');
  return lines.join('\n');
}

/* ── Request Cookie Header Helpers ── */

export function parseRequestCookieHeader(raw: string): RequestCookieItem[] {
  if (!raw || !raw.trim()) return [];
  const items: RequestCookieItem[] = [];
  for (const segment of raw.split(';')) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (key) {
      items.push({ key, value, enabled: true });
    }
  }
  return items;
}

export function serializeRequestCookieHeader(items: readonly RequestCookieItem[]): string {
  const parts: string[] = [];
  for (const item of items) {
    if (!item.enabled) continue;
    const key = item.key.replace(/[;\r\n=]/gu, '').trim();
    if (!key) continue;
    const value = item.value.replace(/[;\r\n]/gu, '').trim();
    parts.push(`${key}=${value}`);
  }
  return parts.join('; ');
}

/* ── Multi-Server URL Switcher Helper ── */

export function matchEndpointServerUrl(
  currentUrl: string,
  knownServers: readonly ApiServerSpec[],
): string {
  const normalizedList = knownServers.map((s) => {
    const t = s.url.trim();
    return t === '/' ? '/' : t.replace(/\/+$/u, '');
  });
  const sorted = normalizedList
    .filter((u) => u && u !== '/')
    .sort((a, b) => b.length - a.length);
  for (const base of sorted) {
    if (currentUrl === base) return base;
    if (currentUrl.startsWith(base)) {
      const nextChar = currentUrl.charAt(base.length);
      if (nextChar === '/' || nextChar === '?' || nextChar === '#') {
        return base;
      }
    }
  }
  if (currentUrl.startsWith('/') && normalizedList.includes('/')) {
    return '/';
  }
  return knownServers[0]?.url ?? '';
}

export function replaceEndpointServerUrl(
  currentUrl: string,
  knownServers: readonly ApiServerSpec[],
  nextServerUrl: string,
): string {
  const rawNext = nextServerUrl.trim();
  if (!rawNext) return currentUrl;
  const isRootRelative = rawNext === '/';
  const nextBase = isRootRelative ? '' : rawNext.replace(/\/+$/u, '');
  if (!isRootRelative && !nextBase) return currentUrl;

  const trimmed = currentUrl.trim();
  if (!trimmed) return isRootRelative ? '/' : nextBase;

  const joinBase = (rest: string): string => {
    if (isRootRelative) {
      if (!rest) return '/';
      return rest.startsWith('/') ? rest : `/${rest}`;
    }
    return `${nextBase}${rest}`;
  };

  // 1. Match longest known server prefix first (preserves base paths like /v2)
  const sorted = [...knownServers]
    .map((s) => s.url.trim().replace(/\/+$/u, ''))
    .filter((u) => u && u !== '/')
    .sort((a, b) => b.length - a.length);
  for (const base of sorted) {
    if (trimmed === base) return isRootRelative ? '/' : nextBase;
    if (trimmed.startsWith(base)) {
      const rest = trimmed.slice(base.length);
      if (!rest || rest.startsWith('/') || rest.startsWith('?') || rest.startsWith('#')) {
        return joinBase(rest);
      }
    }
  }

  // 2. Match {{baseUrl}} template prefix
  if (trimmed.startsWith('{{baseUrl}}')) {
    const rest = trimmed.slice('{{baseUrl}}'.length);
    if (!rest || rest.startsWith('/') || rest.startsWith('?') || rest.startsWith('#')) {
      return joinBase(rest);
    }
  }

  // 3. Fallback: replace origin of any valid absolute URL (unescape template braces on pathname only)
  try {
    const parsed = new URL(trimmed);
    const decodedPath = parsed.pathname.replace(/%7B/giu, '{').replace(/%7D/giu, '}');
    const tail = `${decodedPath}${parsed.search}${parsed.hash}`;
    if (isRootRelative) return tail || '/';
    return `${nextBase}${tail === '/' ? '' : tail}`;
  } catch {
    if (isRootRelative) return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return trimmed.startsWith('/') ? `${nextBase}${trimmed}` : `${nextBase}/${trimmed}`;
  }
}



function stripBaseUrlToOpenApiPath(ep: ApiEndpoint, baseServerUrl?: string): string {
  const cleanUrl = redactEndpointUrl(ep);
  const withoutFrag = cleanUrl.split('#')[0] ?? cleanUrl;
  const withoutQuery = withoutFrag.split('?')[0] ?? withoutFrag;

  if (baseServerUrl && baseServerUrl !== '/') {
    const normalizedBase = baseServerUrl.replace(/\/+$/u, '');
    if (withoutQuery.startsWith(normalizedBase)) {
      const rest = withoutQuery.slice(normalizedBase.length);
      return (rest.startsWith('/') ? rest : `/${rest}`).replace(/%7B/giu, '{').replace(/%7D/giu, '}');
    }
  }

  try {
    const parsed = new URL(withoutQuery);
    return (parsed.pathname || '/').replace(/%7B/giu, '{').replace(/%7D/giu, '}');
  } catch {
    const tplMatch = withoutQuery.match(/^\{\{[^}]+\}\}(\/.*)$/u);
    if (tplMatch && tplMatch[1]) {
      return tplMatch[1];
    }
    return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
  }
}

export function exportCollectionAsOpenApiJson(collection: ApiCollection): string {
  const folderNameMap = new Map<string, string>();
  for (const folder of collection.folders) {
    folderNameMap.set(folder.id, folder.name);
  }

  const servers: ApiServerSpec[] =
    collection.servers && collection.servers.length > 0
      ? collection.servers.map((s) => ({
          url: redactUrl(s.url),
          ...(s.description ? { description: s.description } : {}),
        }))
      : [];

  if (servers.length === 0) {
    for (const ep of collection.endpoints) {
      try {
        const parsed = new URL(redactEndpointUrl(ep));
        servers.push({ url: parsed.origin });
        break;
      } catch {
        /* ignore template-only URLs */
      }
    }
  }

  const primaryServerUrl = servers[0]?.url;
  const securitySchemes: Record<string, unknown> = {};
  const paths: Record<string, Record<string, unknown>> = {};

  for (const ep of collection.endpoints) {
    const pathStr = stripBaseUrlToOpenApiPath(ep, primaryServerUrl);
    const methodKey = ep.method.toLowerCase();
    const secrets = collectEndpointSecrets(ep);

    const params = getEffectiveParams(ep).map((p) => {
      const isSecret =
        (p.in === 'header' && isSensitiveHeaderName(p.name)) ||
        (p.in === 'query' && isSensitiveQueryKey(p.name)) ||
        p.in === 'cookie';
      const safeDefault =
        p.defaultValue !== undefined
          ? isSecret
            ? isTemplatePlaceholder(String(p.defaultValue))
              ? String(p.defaultValue)
              : REDACTED_VALUE
            : redactSecretsInString(String(p.defaultValue), secrets)
          : undefined;
      const safeExample =
        p.example !== undefined
          ? isSecret
            ? isTemplatePlaceholder(String(p.example))
              ? String(p.example)
              : REDACTED_VALUE
            : redactSecretsInString(String(p.example), secrets)
          : undefined;
      return {
        name: p.name,
        in: p.in,
        required: p.required,
        ...(p.description ? { description: redactSecretsInString(p.description, secrets) } : {}),
        ...(safeExample !== undefined ? { example: safeExample } : {}),
        schema: {
          type: p.type.startsWith('array<') ? 'array' : p.type,
          ...(p.format ? { format: p.format } : {}),
          ...(p.enum ? { enum: p.enum } : {}),
          ...(safeDefault !== undefined ? { default: safeDefault } : {}),
        },
      };
    });

    const responsesObj: Record<string, unknown> = {};
    const responses = getEffectiveResponses(ep);
    if (responses.length > 0) {
      for (const r of responses) {
        responsesObj[r.statusCode] = {
          description: r.description || 'Response',
          ...(r.schema
            ? {
                content: {
                  [r.contentType || 'application/json']: {
                    schema: r.schema,
                  },
                },
              }
            : {}),
        };
      }
    } else {
      responsesObj['200'] = { description: 'OK' };
    }

    const opSecurity: Array<Record<string, string[]>> = [];
    for (const sec of getEffectiveSecurity(ep)) {
      const schemeKey = sec.name || `${sec.type}Auth`;
      if (!securitySchemes[schemeKey]) {
        if (sec.type === 'http') {
          securitySchemes[schemeKey] = {
            type: 'http',
            scheme: sec.scheme ?? 'bearer',
            ...(sec.bearerFormat ? { bearerFormat: sec.bearerFormat } : {}),
          };
        } else if (sec.type === 'apiKey') {
          securitySchemes[schemeKey] = {
            type: 'apiKey',
            in: sec.in ?? 'header',
            name: sec.paramName ?? 'X-API-Key',
          };
        } else if (sec.type === 'oauth2') {
          securitySchemes[schemeKey] = {
            type: 'oauth2',
            flows: {
              clientCredentials: {
                tokenUrl: 'https://example.com/oauth/token',
                scopes: Object.fromEntries((sec.scopes ?? []).map((sc) => [sc, sc])),
              },
            },
          };
        }
      }
      if (securitySchemes[schemeKey]) {
        opSecurity.push({ [schemeKey]: sec.scopes ?? [] });
      }
    }

    const folderTag = ep.folderId ? folderNameMap.get(ep.folderId) : undefined;
    const tags =
      ep.docMeta?.tags && ep.docMeta.tags.length > 0
        ? ep.docMeta.tags
        : folderTag
          ? [folderTag]
          : undefined;

    let requestBody: Record<string, unknown> | undefined;
    if (ep.requestSchema) {
      requestBody = {
        ...(ep.docMeta?.requestBodyRequired ? { required: true } : {}),
        ...(ep.docMeta?.requestBodyDescription
          ? { description: redactSecretsInString(ep.docMeta.requestBodyDescription, secrets) }
          : {}),
        content: {
          [ep.docMeta?.requestBodyContentType || 'application/json']: {
            schema: ep.requestSchema,
          },
        },
      };
    } else if (ep.body.mode === 'graphql') {
      const safeGql = buildRedactedGraphqlPayload(
        ep.body.graphql,
        ep.body.content,
        secrets,
      );
      let exampleVal: unknown = safeGql;
      try {
        exampleVal = JSON.parse(safeGql);
      } catch {
        /* keep string */
      }
      requestBody = {
        content: {
          'application/json': {
            example: exampleVal,
          },
        },
      };
    } else if (ep.body.mode === 'json' && ep.body.content.trim()) {
      const safeBody = redactBodyContent(ep.body.content, ep);
      let exampleVal: unknown = safeBody;
      try {
        exampleVal = JSON.parse(safeBody);
      } catch {
        /* keep redacted string */
      }
      requestBody = {
        content: {
          'application/json': {
            example: exampleVal,
          },
        },
      };
    } else if (ep.body.mode === 'form-urlencoded' && (ep.body.formRows?.length ?? 0) > 0) {
      const safeBodyCfg = redactEndpointBodyConfig(ep);
      const props: Record<string, unknown> = {};
      for (const row of safeBodyCfg.formRows ?? []) {
        if (!row.enabled || !row.key.trim()) continue;
        props[row.key.trim()] = {
          type: 'string',
          ...(row.value ? { example: row.value } : {}),
        };
      }
      if (Object.keys(props).length > 0) {
        requestBody = {
          content: {
            'application/x-www-form-urlencoded': {
              schema: {
                type: 'object',
                properties: props,
              },
            },
          },
        };
      }
    }

    const operation: Record<string, unknown> = {
      summary: ep.name,
      ...(ep.description ? { description: redactSecretsInString(ep.description, secrets) } : {}),
      ...(ep.source?.operationId ? { operationId: ep.source.operationId } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
      ...(ep.docMeta?.deprecated ? { deprecated: true } : {}),
      ...(opSecurity.length > 0 ? { security: opSecurity } : {}),
      ...(params.length > 0 ? { parameters: params } : {}),
      ...(requestBody ? { requestBody } : {}),
      responses: responsesObj,
    };

    if (!paths[pathStr]) {
      paths[pathStr] = {};
    }
    paths[pathStr]![methodKey] = operation;
  }

  const allCollectionSecrets = collection.endpoints.flatMap(collectEndpointSecrets);
  const safeColDesc = collection.description
    ? redactSecretsInString(collection.description, allCollectionSecrets)
    : undefined;
  const doc: Record<string, unknown> = {
    openapi: '3.0.3',
    info: {
      title: collection.name || 'API Collection',
      version: collection.version || '1.0.0',
      ...(safeColDesc ? { description: safeColDesc } : {}),
    },
    ...(servers.length > 0 ? { servers } : {}),
    ...(() => {
      const componentsObj: Record<string, unknown> = {};
      if (collection.schemas && collection.schemas.length > 0) {
        const schemasMap: Record<string, unknown> = {};
        for (const model of collection.schemas) {
          if (!model.name.trim()) continue;
          const schemaCopy = structuredClone(model.schema);
          if (model.description && typeof schemaCopy.description !== 'string') {
            schemaCopy.description = redactSecretsInString(model.description, allCollectionSecrets);
          }
          if (model.folderPath) {
            schemaCopy['x-apifox-folder'] = model.folderPath;
          }
          Object.defineProperty(schemasMap, model.name, {
            value: schemaCopy,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
        if (Object.keys(schemasMap).length > 0) {
          componentsObj.schemas = schemasMap;
        }
      }
      if (Object.keys(securitySchemes).length > 0) {
        componentsObj.securitySchemes = securitySchemes;
      }
      return Object.keys(componentsObj).length > 0 ? { components: componentsObj } : {};
    })(),
    paths,
  };

  return `${safeJsonStringify(doc)}
`;
}

function buildRedactedPostmanItem(ep: ApiEndpoint): Record<string, unknown> {
  const secrets = collectEndpointSecrets(ep);
  const safeUrl = redactEndpointUrl(ep);
  const safeBodyCfg = redactEndpointBodyConfig(ep);

  const headers = ep.headers
    .filter((h) => h.key.trim())
    .map((h) => ({
      key: h.key,
      value: isSensitiveHeaderName(h.key)
        ? isTemplatePlaceholder(h.value)
          ? h.value
          : REDACTED_VALUE
        : redactSecretsInString(h.value, secrets),
      disabled: !h.enabled,
    }));

  const query = ep.params
    .filter((p) => p.key.trim())
    .map((p) => ({
      key: p.key,
      value: isSensitiveQueryKey(p.key)
        ? isTemplatePlaceholder(p.value)
          ? p.value
          : REDACTED_VALUE
        : redactSecretsInString(p.value, secrets),
      disabled: !p.enabled,
    }));

  let auth: Record<string, unknown> | undefined;
  if (ep.auth.type === 'bearer') {
    const val = ep.auth.token && isTemplatePlaceholder(ep.auth.token) ? ep.auth.token : REDACTED_VALUE;
    auth = { type: 'bearer', bearer: [{ key: 'token', value: val, type: 'string' }] };
  } else if (ep.auth.type === 'basic') {
    const passVal =
      ep.auth.password && isTemplatePlaceholder(ep.auth.password) ? ep.auth.password : REDACTED_VALUE;
    auth = {
      type: 'basic',
      basic: [
        { key: 'username', value: ep.auth.username || '', type: 'string' },
        { key: 'password', value: passVal, type: 'string' },
      ],
    };
  } else if (ep.auth.type === 'apikey') {
    const keyVal = ep.auth.value && isTemplatePlaceholder(ep.auth.value) ? ep.auth.value : REDACTED_VALUE;
    auth = {
      type: 'apikey',
      apikey: [
        { key: 'key', value: ep.auth.key || 'X-API-Key', type: 'string' },
        { key: 'value', value: keyVal, type: 'string' },
        { key: 'in', value: ep.auth.in || 'header', type: 'string' },
      ],
    };
  }

  let body: Record<string, unknown> | undefined;
  if (safeBodyCfg.mode === 'graphql') {
    const gql = redactGraphqlBodyConfig(safeBodyCfg.graphql, secrets);
    body = {
      mode: 'graphql',
      graphql: {
        query: gql.query || safeBodyCfg.content || '',
        variables: gql.variables ?? '',
      },
    };
  } else if (safeBodyCfg.mode === 'json' && safeBodyCfg.content.trim()) {
    body = {
      mode: 'raw',
      raw: safeBodyCfg.content,
      options: { raw: { language: 'json' } },
    };
  } else if ((safeBodyCfg.mode === 'text' || safeBodyCfg.mode === 'raw') && safeBodyCfg.content.trim()) {
    body = { mode: 'raw', raw: safeBodyCfg.content };
  } else if (safeBodyCfg.mode === 'form-urlencoded' && (safeBodyCfg.formRows?.length ?? 0) > 0) {
    body = {
      mode: 'urlencoded',
      urlencoded: (safeBodyCfg.formRows ?? []).map((row) => ({
        key: row.key,
        value: row.value,
        disabled: !row.enabled,
      })),
    };
  }

  return {
    name: ep.name || `${ep.method} ${safeUrl}`,
    request: {
      method: ep.method,
      header: headers,
      ...(auth ? { auth } : {}),
      ...(body ? { body } : {}),
      url: {
        raw: safeUrl,
        ...(query.length > 0 ? { query } : {}),
      },
      ...(ep.description ? { description: redactSecretsInString(ep.description, secrets) } : {}),
    },
  };
}

export function exportCollectionAsPostmanJson(collection: ApiCollection): string {
  const folderItems: Array<Record<string, unknown>> = [];
  const usedEndpointIds = new Set<string>();

  for (const folder of collection.folders) {
    const eps = collection.endpoints.filter((ep) => ep.folderId === folder.id);
    if (eps.length === 0) continue;
    for (const ep of eps) usedEndpointIds.add(ep.id);
    folderItems.push({
      name: folder.name,
      item: eps.map((ep) => buildRedactedPostmanItem(ep)),
    });
  }

  const rootItems = collection.endpoints
    .filter((ep) => !usedEndpointIds.has(ep.id))
    .map((ep) => buildRedactedPostmanItem(ep));

  const allCollectionSecrets = collection.endpoints.flatMap(collectEndpointSecrets);
  const safeColDesc = collection.description
    ? redactSecretsInString(collection.description, allCollectionSecrets)
    : undefined;
  const doc = {
    info: {
      name: collection.name || 'API Collection',
      ...(safeColDesc ? { description: safeColDesc } : {}),
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: [...folderItems, ...rootItems],
  };

  return `${safeJsonStringify(doc)}
`;
}

export function buildCollectionDownloadFilename(
  collectionName: string,
  format: 'openapi' | 'postman' | 'html' | 'ts-sdk',
): string {
  const slug =
    collectionName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 60) || 'api-collection';
  if (format === 'html') return `${slug}-api-docs.html`;
  if (format === 'ts-sdk') return `${slug}-sdk.ts`;
  return format === 'openapi' ? `${slug}.openapi.json` : `${slug}.postman_collection.json`;
}

/* ── Environment Export (.env & Postman Environment JSON, Secret-Redacted) ── */

function slugifyDownloadName(raw: string, fallback: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 60) || fallback
  );
}

function formatDotEnvValue(value: string): string {
  if (value === '') return '';
  if (/[\s#"'\\\r\n]/u.test(value)) {
    const escaped = value
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n');
    return `"${escaped}"`;
  }
  return value;
}

export function exportEnvironmentAsDotEnv(env: ApiEnvironment): string {
  const lines: string[] = [
    `# Environment: ${env.name || 'Unnamed Environment'}`,
    '# Secret variables are redacted and excluded from plaintext export.',
  ];
  for (const v of env.variables) {
    const key = v.key.trim();
    if (!key) continue;
    const isSensitive =
      v.secret || (isSensitiveEnvKey(key) && v.value.trim() !== '' && !isTemplatePlaceholder(v.value));
    if (isSensitive) {
      lines.push(`# ${key}=${REDACTED_VALUE} (secret)`);
      continue;
    }
    const formatted = formatDotEnvValue(v.value);
    lines.push(v.enabled ? `${key}=${formatted}` : `# ${key}=${formatted}`);
  }
  return `${lines.join('\n')}\n`;
}

export function exportEnvironmentAsPostmanJson(env: ApiEnvironment): string {
  const doc = {
    id: env.id,
    name: env.name || 'Unnamed Environment',
    values: env.variables
      .filter((v) => v.key.trim().length > 0)
      .map((v) => {
        const key = v.key.trim();
        const isSensitive =
          v.secret || (isSensitiveEnvKey(key) && v.value.trim() !== '' && !isTemplatePlaceholder(v.value));
        return {
          key,
          value: isSensitive ? '' : v.value,
          type: isSensitive ? 'secret' : 'default',
          enabled: v.enabled,
        };
      }),
    _postman_variable_scope: 'environment',
  };
  return `${safeJsonStringify(doc)}\n`;
}

export function buildEnvironmentDownloadFilename(
  envName: string,
  format: 'dotenv' | 'postman',
): string {
  const slug = slugifyDownloadName(envName, 'environment');
  return format === 'dotenv' ? `${slug}.env` : `${slug}.postman_environment.json`;
}

/* ── Collection Runner Report Export (Markdown & JSON, Redacted) ── */

function escapeMdCell(raw: string): string {
  return raw.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
}

function sanitizeRunError(error?: string): string | undefined {
  if (!error) return undefined;
  return error.replace(
    /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{3,}/gi,
    `$1 ${REDACTED_VALUE}`,
  );
}

export function exportCollectionRunAsMarkdown(summary: CollectionRunSummary): string {
  const title = summary.folderName
    ? `${summary.collectionName} / ${summary.folderName}`
    : summary.collectionName;
  const passRate =
    summary.total > 0 ? Math.round((summary.passed / summary.total) * 100) : 0;

  const lines: string[] = [
    `# Collection Run Report: ${title}`,
    '',
    `- **Run ID**: \`${summary.runId}\``,
    `- **Started**: ${summary.startedAt}`,
    `- **Finished**: ${summary.finishedAt}`,
    `- **Duration**: ${summary.durationMs} ms`,
    ...(summary.datasetName
      ? [`- **Dataset**: ${escapeMdCell(summary.datasetName)} (${summary.iterationCount ?? 1} rows)`]
      : []),
    `- **Result**: ${summary.passed} Passed / ${summary.failed} Failed (${summary.total} Total, ${passRate}%)`,
    '',
    '| # | Method | Endpoint | Status | Duration | Assertions | Schema | Result |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const item of summary.items) {
    const statusCell = item.status !== null ? `HTTP ${item.status}` : 'ERR';
    const assertCell =
      item.assertionsTotal > 0 ? `${item.assertionsPassed}/${item.assertionsTotal}` : '—';
    const schemaCell =
      item.schemaValid === undefined
        ? '—'
        : item.schemaValid
          ? 'Valid'
          : `Invalid (${item.schemaViolations?.length ?? 0})`;
    const resultCell = item.passed ? 'PASS' : 'FAIL';
    lines.push(
      `| ${item.index} | \`${item.method}\` | ${escapeMdCell(item.rowLabel ? `[${item.rowLabel}] ${item.endpointName}` : item.endpointName)} | ${statusCell} | ${item.durationMs} ms | ${assertCell} | ${schemaCell} | ${resultCell} |`,
    );
  }

  const failures = summary.items.filter((i) => !i.passed);
  if (failures.length > 0) {
    lines.push('', '## Failures', '');
    for (const item of failures) {
      lines.push(`### ${item.index}. \`${item.method}\` ${escapeMdCell(item.endpointName)}`);
      lines.push(`- **URL**: \`${redactUrl(item.url)}\``);
      lines.push(`- **Status**: ${item.status !== null ? `HTTP ${item.status}` : 'Network/Error'}`);
      if (item.error) {
        lines.push(`- **Error**: ${sanitizeRunError(item.error)}`);
      }
      if (item.failedAssertions.length > 0) {
        lines.push('- **Failed Assertions**:');
        for (const fa of item.failedAssertions) {
          lines.push(`  - ${sanitizeRunError(fa.message) ?? fa.message}`);
        }
      }
      if (item.schemaViolations && item.schemaViolations.length > 0) {
        lines.push('- **Schema Violations**:');
        for (const v of item.schemaViolations) {
          lines.push(`  - \`${v.path}\`: ${sanitizeRunError(v.message) ?? v.message}`);
        }
      }
      lines.push('');
    }
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

export function exportCollectionRunAsJson(summary: CollectionRunSummary): string {
  const safeSummary: CollectionRunSummary = {
    ...summary,
    items: summary.items.map((item) => ({
      ...item,
      url: redactUrl(item.url),
      ...(item.error ? { error: sanitizeRunError(item.error) } : {}),
      failedAssertions: item.failedAssertions.map((fa) => ({
        ...fa,
        message: sanitizeRunError(fa.message) ?? fa.message,
      })),
      ...(item.schemaViolations
        ? {
            schemaViolations: item.schemaViolations.map((v) => ({
              ...v,
              message: sanitizeRunError(v.message) ?? v.message,
            })),
          }
        : {}),
    })),
  };
  return `${safeJsonStringify(safeSummary)}\n`;
}

export function buildRunReportDownloadFilename(
  collectionName: string,
  format: 'markdown' | 'json',
): string {
  const slug = slugifyDownloadName(collectionName, 'collection-run');
  return format === 'markdown' ? `${slug}-run-report.md` : `${slug}-run-report.json`;
}

/* ── WebSocket Session Sanitization & Transcript Export (Markdown & JSON) ── */

function extractLiteralUrlSecrets(rawUrl: string): string[] {
  const out: string[] = [];
  const trimmed = rawUrl.trim();
  if (!trimmed) return out;
  const userinfoMatch = trimmed.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/@\s:]+:([^@\/\s]+)@/u);
  if (userinfoMatch?.[1]) {
    let pw = userinfoMatch[1];
    try {
      pw = decodeURIComponent(pw);
    } catch {
      /* keep raw */
    }
    pushSecretIfLiteral(out, pw);
  }
  const collectPairs = (segment: string) => {
    for (const pair of segment.split('&')) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx < 0) continue;
      let k = pair.slice(0, eqIdx);
      let v = pair.slice(eqIdx + 1);
      try {
        k = decodeURIComponent(k);
      } catch {
        /* keep raw */
      }
      try {
        v = decodeURIComponent(v);
      } catch {
        /* keep raw */
      }
      if (isSensitiveQueryKey(k) || isSensitiveHeaderName(k)) {
        pushSecretIfLiteral(out, v);
      }
    }
  };
  const hashIdx = trimmed.indexOf('#');
  const beforeHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  if (hashIdx >= 0) collectPairs(trimmed.slice(hashIdx + 1));
  const qIdx = beforeHash.indexOf('?');
  if (qIdx >= 0) collectPairs(beforeHash.slice(qIdx + 1));
  return out;
}

function redactWsUrlPreserveTemplates(rawUrl: string, extraSecrets: readonly string[] = []): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let clean = redactUrl(trimmed, extraSecrets).replace(/%7B/giu, '{').replace(/%7D/giu, '}');
  clean = clean.replace(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/@\s:]+):([^@\/\s]+)@/u, `$1:${REDACTED_VALUE}@`);
  const hashIdx = clean.indexOf('#');
  let hashPart = '';
  if (hashIdx >= 0) {
    hashPart = `#${redactQueryLikePairs(clean.slice(hashIdx + 1))}`;
    clean = clean.slice(0, hashIdx);
  }
  const qIdx = clean.indexOf('?');
  if (qIdx >= 0) {
    const base = clean.slice(0, qIdx);
    const query = clean.slice(qIdx + 1);
    clean = `${base}?${redactQueryLikePairs(query)}`;
  }
  return `${clean}${hashPart}`;
}

export function redactWsPayloadText(raw: string, secrets: readonly string[] = []): string {
  let clean = redactSecretsInString(raw, secrets);
  clean = clean.replace(
    /\b(Bearer|Basic)\s+(?!\{\{[^{}]+\}\})[A-Za-z0-9._~+/=-]{3,}/giu,
    `$1 ${REDACTED_VALUE}`,
  );
  try {
    const parsed = JSON.parse(clean) as unknown;
    return JSON.stringify(redactJsonValue(parsed), null, 2);
  } catch {
    clean = clean.replace(
      /(^|[?&#\s])([a-zA-Z0-9_-]+)=([^&#\s]+)/gu,
      (full, prefix: string, key: string, val: string) => {
        if ((isSensitiveQueryKey(key) || isSensitiveHeaderName(key)) && !isTemplatePlaceholder(val)) {
          return `${prefix}${key}=${REDACTED_VALUE}`;
        }
        return full;
      },
    );
    clean = clean.replace(
      /"([a-zA-Z0-9_-]+)"(\s*:\s*)"((?:\\.|[^"\\])*)"/gu,
      (full, key: string, sep: string, val: string) => {
        if ((isSensitiveQueryKey(key) || isSensitiveHeaderName(key)) && !isTemplatePlaceholder(val)) {
          return `"${key}"${sep}"${REDACTED_VALUE}"`;
        }
        return full;
      },
    );
    return clean;
  }
}

export function sanitizeWsSessionForSave(session: WsSavedSession): WsSavedSession {
  const literalSecrets: string[] = extractLiteralUrlSecrets(session.url || '');
  for (const row of session.headers ?? []) {
    if (isSensitiveHeaderName(row.key)) {
      pushSecretIfLiteral(literalSecrets, row.value);
    }
  }
  const safeHeaders = (session.headers ?? []).map((row) => {
    if (isSensitiveHeaderName(row.key)) {
      const trimmed = row.value.trim();
      if (!trimmed) return { ...row };
      // Preserve {{var}} or Bearer {{var}} templates; scrub literal secrets
      const stripped = trimmed.replace(/^(?:Bearer|Basic)\s+/iu, '').trim();
      if (isTemplatePlaceholder(trimmed) || isTemplatePlaceholder(stripped)) {
        return { ...row };
      }
      return { ...row, value: REDACTED_VALUE };
    }
    return { ...row };
  });

  const safeUrl = redactWsUrlPreserveTemplates(session.url || '', literalSecrets);
  const safeHeartbeat = session.heartbeat
    ? {
        ...session.heartbeat,
        ...(typeof session.heartbeat.payload === 'string' && session.heartbeat.payload.trim()
          ? { payload: redactWsPayloadText(session.heartbeat.payload, literalSecrets) }
          : {}),
      }
    : undefined;
  const safeSamplePayload =
    typeof session.samplePayload === 'string' && session.samplePayload.trim()
      ? redactWsPayloadText(session.samplePayload, literalSecrets)
      : session.samplePayload;

  return {
    ...session,
    name: session.name.trim() || 'WebSocket Session',
    url: safeUrl,
    protocols: (session.protocols ?? []).map((p) => p.trim()).filter(Boolean),
    headers: safeHeaders,
    ...(safeHeartbeat ? { heartbeat: safeHeartbeat } : {}),
    ...(session.reconnect ? { reconnect: { ...session.reconnect } } : {}),
    ...(safeSamplePayload !== undefined ? { samplePayload: safeSamplePayload } : {}),
  };
}

function escapeMarkdownFence(text: string): string {
  return text.replace(/```/gu, '\\`\\`\\`');
}

export function exportWsTranscriptAsMarkdown(
  ws: WsSessionState,
  frames: readonly WsFrameRecord[] = ws.messages,
): string {
  const safeUrl = redactWsUrlPreserveTemplates(ws.redactedUrl || ws.url || '');
  const lines: string[] = [
    '# WebSocket Transcript',
    '',
    `- **URL**: \`${safeUrl || '—'}\``,
    `- **Status**: ${ws.status}`,
  ];
  if (ws.protocol) {
    lines.push(`- **Subprotocol**: \`${ws.protocol}\``);
  }
  if (ws.connectedAt) {
    lines.push(`- **Connected At**: ${ws.connectedAt}`);
  }
  if (ws.heartbeat?.enabled) {
    const rttPart = typeof ws.lastRttMs === 'number' ? `, Last RTT: ${ws.lastRttMs} ms` : '';
    lines.push(
      `- **Heartbeat**: ${ws.heartbeat.mode} every ${ws.heartbeat.intervalMs} ms (Sent: ${ws.pingsSent ?? 0}, Pong: ${ws.pongsReceived ?? 0}${rttPart})`,
    );
  }
  lines.push(`- **Exported Frames**: ${frames.length}`, '');

  if (frames.length === 0) {
    lines.push('_No frames captured._', '');
    return `${lines.join('\n').trimEnd()}\n`;
  }

  for (let i = 0; i < frames.length; i += 1) {
    const f = frames[i]!;
    const safePayload = redactWsPayloadText(f.payload);
    const trimmed = safePayload.trim();
    const lang = trimmed.startsWith('{') || trimmed.startsWith('[') ? 'json' : 'text';
    lines.push(
      `### ${i + 1}. [${f.direction.toUpperCase()}] ${f.timestamp} (${f.sizeBytes} B)${f.truncated ? ' [truncated]' : ''}`,
      '',
      `\`\`\`${lang}`,
      escapeMarkdownFence(safePayload),
      '```',
      '',
    );
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

export function exportWsTranscriptAsJson(
  ws: WsSessionState,
  frames: readonly WsFrameRecord[] = ws.messages,
): string {
  const hbMeta = ws.heartbeat
    ? (() => {
        const { payload: _omit, ...rest } = ws.heartbeat;
        return rest;
      })()
    : undefined;
  const doc = {
    exportedAt: new Date().toISOString(),
    url: redactWsUrlPreserveTemplates(ws.redactedUrl || ws.url || ''),
    status: ws.status,
    ...(ws.protocol ? { protocol: ws.protocol } : {}),
    ...(ws.connectedAt ? { connectedAt: ws.connectedAt } : {}),
    ...(hbMeta ? { heartbeat: hbMeta } : {}),
    ...(typeof ws.pingsSent === 'number' ? { pingsSent: ws.pingsSent } : {}),
    ...(typeof ws.pongsReceived === 'number' ? { pongsReceived: ws.pongsReceived } : {}),
    ...(typeof ws.lastRttMs === 'number' ? { lastRttMs: ws.lastRttMs } : {}),
    frameCount: frames.length,
    frames: frames.map((f) => ({
      id: f.id,
      direction: f.direction,
      timestamp: f.timestamp,
      sizeBytes: f.sizeBytes,
      ...(f.truncated ? { truncated: true } : {}),
      payload: redactWsPayloadText(f.payload),
    })),
  };
  return `${safeJsonStringify(doc)}\n`;
}

export function buildWsTranscriptFilename(
  url: string,
  format: 'markdown' | 'json',
): string {
  let label = 'websocket';
  try {
    const parsed = new URL(url);
    const hostPath = `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`;
    label = hostPath || 'websocket';
  } catch {
    label = url.replace(/^[a-zA-Z]+:\/\//u, '').split(/[?#]/u)[0] || 'websocket';
  }
  const slug = slugifyDownloadName(label, 'websocket');
  return format === 'markdown' ? `${slug}-ws-transcript.md` : `${slug}-ws-transcript.json`;
}


function escapeHtml(raw: string): string {
  return raw
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
}

/**
 * Generates a self-contained, offline single-file HTML5 API documentation page for a collection.
 * All user-authored text is strictly HTML-escaped (XSS-safe) and all secrets are scrubbed.
 */
export function exportCollectionAsHtmlDoc(
  collection: ApiCollection,
  extraSecretValues: readonly string[] = [],
): string {
  const safeTitle = escapeHtml(redactSecretsInString(collection.name || 'API Documentation', extraSecretValues));
  const safeDesc = collection.description
    ? escapeHtml(redactSecretsInString(collection.description, extraSecretValues))
    : '';
  const generatedAt = new Date().toISOString();

  const methodColors: Record<string, string> = {
    GET: '#10b981',
    POST: '#3b82f6',
    PUT: '#f59e0b',
    PATCH: '#8b5cf6',
    DELETE: '#ef4444',
    HEAD: '#64748b',
    OPTIONS: '#06b6d4',
  };

  const folderNameById = new Map<string, string>();
  for (const f of collection.folders ?? []) {
    folderNameById.set(f.id, f.name);
  }

  const navItems: string[] = [];
  const sections: string[] = [];

  collection.endpoints.forEach((ep, idx) => {
    const anchor = `ep-${idx + 1}`;
    const color = Object.prototype.hasOwnProperty.call(methodColors, ep.method) ? methodColors[ep.method]! : '#64748b';
    const epSecrets = [...collectEndpointSecrets(ep), ...extraSecretValues];
    const safeUrl = redactSecretsInString(redactEndpointUrl(ep), epSecrets);
    const safeEpName = redactSecretsInString(ep.name || safeUrl, epSecrets);
    const safeEpDesc = ep.description ? redactSecretsInString(ep.description, epSecrets) : '';
    const curl = redactSecretsInString(buildRedactedCurl(ep, safeUrl, epSecrets), epSecrets);
    const rawFolderLabel = ep.folderId ? folderNameById.get(ep.folderId) : undefined;
    const folderLabel = rawFolderLabel ? redactSecretsInString(rawFolderLabel, epSecrets) : undefined;
    const params = getEffectiveParams(ep);

    navItems.push(
      `<li><a href="#${anchor}"><span class="m" style="background:${color}">${escapeHtml(ep.method)}</span><span class="t">${escapeHtml(safeEpName)}</span></a></li>`,
    );

    const paramRows = params
      .map(
        (p) =>
          `<tr><td><code>${escapeHtml(p.name)}</code></td><td>${escapeHtml(p.in)}</td><td>${escapeHtml(p.type || 'string')}</td><td>${p.required ? 'Yes' : 'No'}</td><td>${escapeHtml(redactSecretsInString(p.description || '', epSecrets))}</td></tr>`,
      )
      .join('');

    const paramsHtml =
      params.length > 0
        ? `<h3>Parameters</h3><table><thead><tr><th>Name</th><th>In</th><th>Type</th><th>Required</th><th>Description</th></tr></thead><tbody>${paramRows}</tbody></table>`
        : '';

    const reqSchemaHtml = ep.requestSchema
      ? `<h3>Request Schema</h3><pre><code>${escapeHtml(redactSecretsInString(JSON.stringify(ep.requestSchema, null, 2), epSecrets))}</code></pre>`
      : '';

    const respSchemaHtml = ep.responseSchema
      ? `<h3>Response Schema</h3><pre><code>${escapeHtml(redactSecretsInString(JSON.stringify(ep.responseSchema, null, 2), epSecrets))}</code></pre>`
      : '';

    sections.push(`<section id="${anchor}" class="ep-card">
  <div class="ep-head">
    <span class="m-lg" style="background:${color}">${escapeHtml(ep.method)}</span>
    <h2>${escapeHtml(safeEpName)}</h2>
    ${folderLabel ? `<span class="tag">${escapeHtml(folderLabel)}</span>` : ''}
    ${ep.docMeta?.deprecated ? '<span class="tag dep">Deprecated</span>' : ''}
  </div>
  <div class="ep-url"><code>${escapeHtml(safeUrl)}</code></div>
  ${safeEpDesc ? `<p class="ep-desc">${escapeHtml(safeEpDesc)}</p>` : ''}
  ${paramsHtml}
  ${reqSchemaHtml}
  ${respSchemaHtml}
  <h3>cURL Example</h3>
  <pre><code>${escapeHtml(curl)}</code></pre>
</section>`);
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${safeTitle} — API Documentation</title>
<style>
  :root { --bg:#ffffff; --fg:#0f172a; --muted:#64748b; --card:#f8fafc; --border:#e2e8f0; --code:#0f172a; --code-bg:#f1f5f9; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#0b1120; --fg:#f1f5f9; --muted:#94a3b8; --card:#111827; --border:#1e293b; --code:#e2e8f0; --code-bg:#0f172a; }
  }
  * { box-sizing: border-box; }
  body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background:var(--bg); color:var(--fg); display:flex; min-height:100vh; }
  aside { width:280px; flex-shrink:0; border-right:1px solid var(--border); padding:20px 14px; position:sticky; top:0; height:100vh; overflow-y:auto; background:var(--card); }
  aside h1 { font-size:16px; margin:0 0 6px; }
  aside .meta { font-size:12px; color:var(--muted); margin-bottom:14px; }
  aside ul { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:4px; }
  aside li a { display:flex; align-items:center; gap:8px; padding:6px 8px; border-radius:6px; text-decoration:none; color:var(--fg); font-size:13px; }
  aside li a:hover { background:var(--border); }
  .m { font-size:10px; font-weight:700; color:#fff; padding:2px 6px; border-radius:4px; min-width:44px; text-align:center; }
  .m-lg { font-size:12px; font-weight:700; color:#fff; padding:4px 8px; border-radius:5px; }
  .t { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  main { flex:1; max-width:920px; padding:28px 36px; }
  .ep-card { border:1px solid var(--border); border-radius:10px; padding:20px; margin-bottom:24px; background:var(--card); }
  .ep-head { display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:10px; }
  .ep-head h2 { margin:0; font-size:18px; }
  .tag { font-size:11px; padding:2px 8px; border-radius:999px; border:1px solid var(--border); color:var(--muted); }
  .tag.dep { color:#ef4444; border-color:#ef4444; }
  .ep-url { font-size:13px; background:var(--code-bg); padding:8px 12px; border-radius:6px; overflow-x:auto; margin-bottom:12px; }
  .ep-desc { color:var(--muted); font-size:14px; line-height:1.5; }
  h3 { font-size:13px; text-transform:uppercase; letter-spacing:0.04em; color:var(--muted); margin:16px 0 8px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { text-align:left; padding:7px 10px; border-bottom:1px solid var(--border); }
  pre { background:var(--code-bg); color:var(--code); padding:12px; border-radius:6px; overflow-x:auto; font-size:12px; line-height:1.5; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  @media (max-width: 780px) { body { flex-direction:column; } aside { width:100%; height:auto; position:static; border-right:none; border-bottom:1px solid var(--border); } main { padding:18px; } }
</style>
</head>
<body>
  <aside>
    <h1>${safeTitle}</h1>
    <div class="meta">${collection.endpoints.length} endpoints · Generated ${escapeHtml(generatedAt)}</div>
    <ul>${navItems.join('')}</ul>
  </aside>
  <main>
    <header style="margin-bottom:24px;">
      <h1 style="margin:0 0 8px;">${safeTitle}</h1>
      ${safeDesc ? `<p class="ep-desc">${safeDesc}</p>` : ''}
    </header>
    ${sections.join('\n')}
  </main>
</body>
</html>
`;
}


function toCamelIdentifier(raw: string, fallback = 'callEndpoint'): string {
  const pascal = toPascalIdentifier(raw, fallback);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

/**
 * Generates a zero-dependency, strongly-typed TypeScript Fetch SDK client for an entire collection.
 * All secrets are scrubbed and all string literals are JSON-escaped.
 */
export function exportCollectionAsTsSdk(
  collection: ApiCollection,
  extraSecretValues: readonly string[] = [],
): string {
  const clientPascal = toPascalIdentifier(collection.name || 'Api', 'Api');
  const lines: string[] = [
    `/* Auto-generated TypeScript Fetch SDK for ${redactSecretsInString(collection.name || 'API Collection', extraSecretValues).replace(/\*\//gu, '* /')} */`,
    '/* Zero dependencies — works in Node 18+, Deno, Bun, and modern browsers. */',
    '',
    'export interface ApiClientConfig {',
    '  baseUrl: string;',
    '  headers?: Record<string, string>;',
    '  fetchImpl?: typeof fetch;',
    '}',
    '',
    'export interface ApiCallOptions {',
    '  pathParams?: Record<string, string | number>;',
    '  query?: Record<string, string | number | boolean | undefined>;',
    '  headers?: Record<string, string>;',
    '  body?: unknown;',
    '  signal?: AbortSignal;',
    '}',
    '',
  ];

  // Emit reusable Data Models if present (ApiDataModel[] array; fallback for legacy record shapes)
  const usedTypes = new Set<string>(['ApiClientConfig', 'ApiCallOptions']);
  if (Array.isArray(collection.schemas)) {
    for (const model of collection.schemas) {
      if (!model || typeof model.name !== 'string' || !model.name.trim()) continue;
      let typeName = toPascalIdentifier(model.name, 'Model');
      let suffix = 2;
      while (usedTypes.has(typeName)) {
        typeName = `${toPascalIdentifier(model.name, 'Model')}${suffix}`;
        suffix += 1;
      }
      usedTypes.add(typeName);
      lines.push(`export type ${typeName} = ${schemaToTsType(model.schema)};`, '');
    }
  } else if (collection.schemas && typeof collection.schemas === 'object') {
    for (const [schemaName, schemaObj] of Object.entries(collection.schemas as Record<string, unknown>)) {
      let typeName = toPascalIdentifier(schemaName, 'Model');
      let suffix = 2;
      while (usedTypes.has(typeName)) {
        typeName = `${toPascalIdentifier(schemaName, 'Model')}${suffix}`;
        suffix += 1;
      }
      usedTypes.add(typeName);
      lines.push(`export type ${typeName} = ${schemaToTsType(schemaObj)};`, '');
    }
  }

  const usedMethods = new Set<string>();
  const methodBlocks: string[] = [];

  for (const ep of collection.endpoints) {
    const epSecrets = [...collectEndpointSecrets(ep), ...extraSecretValues];
    const safeUrl = redactSecretsInString(redactEndpointUrl(ep), epSecrets);
    let pathTemplate = safeUrl;
    try {
      if (/^https?:\/\//iu.test(safeUrl)) {
        pathTemplate = (new URL(safeUrl).pathname || '/')
          .replace(/%7B/giu, '{')
          .replace(/%7D/giu, '}');
      }
    } catch {
      pathTemplate = safeUrl.replace(/^\{\{\s*[a-zA-Z0-9_$.-]+\s*\}\}/u, '').split(/[?#]/u)[0] || '/';
    }
    if (!pathTemplate.startsWith('/')) pathTemplate = `/${pathTemplate}`;

    const baseFnName = toCamelIdentifier(`${ep.method.toLowerCase()} ${ep.name || pathTemplate}`, 'request');
    let fnName = baseFnName;
    let idx = 2;
    while (usedMethods.has(fnName)) {
      fnName = `${baseFnName}${idx}`;
      idx += 1;
    }
    usedMethods.add(fnName);

    const respType = ep.responseSchema ? schemaToTsType(ep.responseSchema) : 'unknown';
    const safeDocName = redactSecretsInString(ep.name || pathTemplate, epSecrets).replace(/\*\//gu, '* /');

    methodBlocks.push(
      `    /** ${ep.method} ${safeDocName} */`,
      `    async ${fnName}(options: ApiCallOptions = {}): Promise<${respType}> {`,
      `      return request<${respType}>(${JSON.stringify(ep.method)}, ${JSON.stringify(pathTemplate)}, options);`,
      '    },',
    );
  }

  lines.push(
    `export function create${clientPascal}Client(config: ApiClientConfig) {`,
    '  const fetchFn = config.fetchImpl ?? fetch;',
    '  const base = config.baseUrl.replace(/\/+$/u, "");',
    '',
    '  async function request<T>(method: string, pathTpl: string, options: ApiCallOptions = {}): Promise<T> {',
    '    let resolvedPath = pathTpl;',
    '    if (options.pathParams) {',
    '      for (const [k, v] of Object.entries(options.pathParams)) {',
    '        const encoded = encodeURIComponent(String(v));',
    '        const escapedKey = k.replace(/[.*+?^${}()|[\\]\\\\]/gu, "\\\\$&");',
    '        resolvedPath = resolvedPath.replaceAll(`{${k}}`, encoded).replace(new RegExp(`:${escapedKey}(?=/|$)`, "gu"), encoded);',
    '      }',
    '    }',
    '    const url = new URL(`${base}${resolvedPath}`);',
    '    if (options.query) {',
    '      for (const [k, v] of Object.entries(options.query)) {',
    '        if (v !== undefined) url.searchParams.set(k, String(v));',
    '      }',
    '    }',
    '    const headers: Record<string, string> = { ...(config.headers ?? {}), ...(options.headers ?? {}) };',
    '    let body: string | undefined;',
    '    if (options.body !== undefined && method !== "GET" && method !== "HEAD") {',
    '      if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {',
    '        headers["Content-Type"] = "application/json";',
    '      }',
    '      body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);',
    '    }',
    '    const res = await fetchFn(url.toString(), { method, headers, body, signal: options.signal });',
    '    if (!res.ok) {',
    '      throw new Error(`HTTP ${res.status} ${res.statusText}`);',
    '    }',
    '    const ct = res.headers.get("content-type") ?? "";',
    '    return (ct.includes("application/json") ? await res.json() : await res.text()) as T;',
    '  }',
    '',
    '  return {',
    ...methodBlocks,
    '  };',
    '}',
    '',
  );

  return lines.join('\n');
}
