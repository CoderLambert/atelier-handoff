/**
 * @file 提供 cURL 解析器、OpenAPI 3.0 / Swagger 2.0（JSON/YAML）导入器、Postman v2.1 导入器与幂等集合合并引擎。
 * @implementation 支持多行 cURL（-X/-H/-d/--data/--data-raw/-u/--compressed）、YAML/JSON 双格式 OpenAPI/Swagger 解析（含 requestSchema/responseSchema 提取）、Postman 递归目录导入，并按 source 元数据幂等合并集合同时保留用户自定义断言与提取规则。
 * @updated 2026-12-18T12:25:00-08:00
 */
import { isSensitiveEnvKey, redactUrl } from './redaction.js';
import { parse as parseYaml } from 'yaml';
import { extractRefSchemaName, makeSchemaRef } from './data-models.js';
import { generateExampleFromSchema, resolveSchemaRef } from './schema-engine.js';
import {
  HTTP_METHODS,
  REDACTED_VALUE,
  createEmptyEndpoint,
  type ApiCollection,
  type ApiDataModel,
  type ApiEndpoint,
  type ApiFolder,
  type ApiServerSpec,
  type AuthConfig,
  type BodyConfig,
  type EndpointDocMeta,
  type EndpointParameterDoc,
  type EndpointParameterLocation,
  type EndpointResponseDoc,
  type EndpointSecurityDoc,
  type EndpointSourceMeta,
  type HttpMethod,
  type KeyValueRow,
} from './types.js';

const METHOD_SET = new Set<string>(HTTP_METHODS);

function normalizeMethod(raw: string | undefined, fallback: HttpMethod = 'GET'): HttpMethod {
  const upper = String(raw ?? '').trim().toUpperCase();
  return METHOD_SET.has(upper) ? (upper as HttpMethod) : fallback;
}

function makeId(prefix: string, seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}-${(hash >>> 0).toString(36)}`;
}

function kvRow(
  key: string,
  value: string,
  enabled = true,
  description?: string,
  required?: boolean,
): KeyValueRow {
  return {
    id: makeId('kv', `${key}:${value}:${Math.random()}`),
    key,
    value,
    enabled,
    ...(description ? { description } : {}),
    ...(required ? { required: true } : {}),
  };
}

/* ── 1. cURL Parser ── */

function tokenizeShellArgs(command: string): string[] {
  const normalized = command
    .replace(/\\\r?\n/gu, ' ')
    .replace(/\^\r?\n/gu, ' ')
    .trim();
  const tokens: string[] = [];
  let current = '';
  let quote: "'" | '"' | null = null;
  let hasToken = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (quote === '"') {
      if (ch === '\\' && i + 1 < normalized.length) {
        const next = normalized[i + 1]!;
        if (next === '"' || next === '\\' || next === '$' || next === '`') {
          current += next;
          i += 1;
          continue;
        }
      }
      if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (ch === '\\' && i + 1 < normalized.length) {
      current += normalized[i + 1]!;
      hasToken = true;
      i += 1;
      continue;
    }
    if (/\s/u.test(ch)) {
      if (hasToken || current.length > 0) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }

  if (hasToken || current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

export function parseCurlCommand(rawCurl: string): ApiEndpoint {
  const tokens = tokenizeShellArgs(rawCurl);
  if (tokens.length === 0) {
    throw new Error('Empty cURL command.');
  }

  let idx = tokens[0]?.toLowerCase() === 'curl' ? 1 : 0;
  let method: HttpMethod | null = null;
  let url = '';
  let forceGet = false;
  const headers: KeyValueRow[] = [];
  const dataChunks: string[] = [];
  let auth: AuthConfig = { type: 'none' };

  while (idx < tokens.length) {
    const token = tokens[idx]!;
    if (token === '-X' || token === '--request') {
      method = normalizeMethod(tokens[idx + 1], 'GET');
      idx += 2;
      continue;
    }
    if (token === '-H' || token === '--header') {
      const headerStr = tokens[idx + 1] ?? '';
      const sep = headerStr.indexOf(':');
      if (sep > 0) {
        const key = headerStr.slice(0, sep).trim();
        const val = headerStr.slice(sep + 1).trim();
        if (key.toLowerCase() === 'authorization' && val.toLowerCase().startsWith('bearer ')) {
          auth = { type: 'bearer', token: val.slice(7).trim() };
        } else {
          headers.push(kvRow(key, val));
        }
      }
      idx += 2;
      continue;
    }
    if (
      token === '-d' ||
      token === '--data' ||
      token === '--data-raw' ||
      token === '--data-binary' ||
      token === '--data-urlencode'
    ) {
      dataChunks.push(tokens[idx + 1] ?? '');
      idx += 2;
      continue;
    }
    if (token === '-u' || token === '--user') {
      const pair = tokens[idx + 1] ?? '';
      const colon = pair.indexOf(':');
      auth =
        colon >= 0
          ? { type: 'basic', username: pair.slice(0, colon), password: pair.slice(colon + 1) }
          : { type: 'basic', username: pair, password: '' };
      idx += 2;
      continue;
    }
    if (token === '-G' || token === '--get') {
      forceGet = true;
      idx += 1;
      continue;
    }
    if (token === '--url') {
      url = tokens[idx + 1] ?? '';
      idx += 2;
      continue;
    }
    if (
      token === '--compressed' ||
      token === '-k' ||
      token === '--insecure' ||
      token === '-L' ||
      token === '--location' ||
      token === '-s' ||
      token === '--silent' ||
      token === '-v' ||
      token === '--verbose' ||
      token === '-i' ||
      token === '--include'
    ) {
      idx += 1;
      continue;
    }
    if (token.startsWith('-')) {
      // Skip unknown option and its likely value if next token doesn't look like URL or option
      const next = tokens[idx + 1];
      if (next && !next.startsWith('-') && !/^https?:\/\//iu.test(next)) {
        idx += 2;
      } else {
        idx += 1;
      }
      continue;
    }
    if (!url) {
      url = token;
    }
    idx += 1;
  }

  if (!url) {
    throw new Error('Could not find target URL in cURL command.');
  }

  const params: KeyValueRow[] = [];
  let cleanUrl = url;
  try {
    const parsed = new URL(url);
    for (const [k, v] of parsed.searchParams.entries()) {
      params.push(kvRow(k, v));
    }
    parsed.search = '';
    cleanUrl = parsed.toString();
  } catch {
    /* Keep template URL as-is. */
  }

  let body: BodyConfig = { mode: 'none', content: '' };
  if (dataChunks.length > 0 && !forceGet) {
    const combined = dataChunks.join('&');
    const ctHeader = headers.find((h) => h.key.toLowerCase() === 'content-type')?.value.toLowerCase() ?? '';
    if (ctHeader.includes('x-www-form-urlencoded')) {
      const formRows: KeyValueRow[] = [];
      for (const pair of combined.split('&')) {
        if (!pair) continue;
        const eq = pair.indexOf('=');
        const k = eq >= 0 ? decodeURIComponent(pair.slice(0, eq)) : decodeURIComponent(pair);
        const v = eq >= 0 ? decodeURIComponent(pair.slice(eq + 1)) : '';
        formRows.push(kvRow(k, v));
      }
      body = { mode: 'form-urlencoded', content: '', formRows };
    } else {
      let isJson = ctHeader.includes('json');
      if (!isJson) {
        const trimmed = combined.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          try {
            JSON.parse(trimmed);
            isJson = true;
          } catch {
            isJson = false;
          }
        }
      }
      body = {
        mode: isJson ? 'json' : 'text',
        content: combined,
      };
    }
  } else if (dataChunks.length > 0 && forceGet) {
    for (const chunk of dataChunks) {
      for (const pair of chunk.split('&')) {
        if (!pair) continue;
        const eq = pair.indexOf('=');
        params.push(
          kvRow(
            eq >= 0 ? pair.slice(0, eq) : pair,
            eq >= 0 ? pair.slice(eq + 1) : '',
          ),
        );
      }
    }
  }

  const finalMethod: HttpMethod = forceGet
    ? 'GET'
    : method ?? (dataChunks.length > 0 ? 'POST' : 'GET');

  let name = `${finalMethod} ${cleanUrl}`;
  try {
    const u = new URL(cleanUrl);
    name = `${finalMethod} ${u.pathname || '/'}`;
  } catch {
    /* keep */
  }

  return createEmptyEndpoint({
    name,
    method: finalMethod,
    url: cleanUrl,
    params,
    headers,
    auth,
    body,
    source: { kind: 'curl', origin: 'curl' },
  });
}

/* ── 2. Structured Document Parser (JSON / YAML) ── */

export function parseStructuredDocument(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Empty import content.');
  }
  let parsed: unknown;
  try {
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      parsed = JSON.parse(trimmed);
    } else {
      parsed = parseYaml(trimmed);
    }
  } catch {
    // Fallback to YAML parser for JSON-with-comments or vice versa
    parsed = parseYaml(trimmed);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Imported document must be a JSON or YAML object.');
  }
  return parsed as Record<string, unknown>;
}

/* ── 3. OpenAPI 3.0 / Swagger 2.0 Importer ── */

function substituteServerVariables(rawUrl: string, rawVars: unknown): string {
  if (!rawVars || typeof rawVars !== 'object' || Array.isArray(rawVars)) return rawUrl;
  let resolved = rawUrl;
  for (const [varName, rawDef] of Object.entries(rawVars as Record<string, unknown>)) {
    if (!rawDef || typeof rawDef !== 'object' || Array.isArray(rawDef)) continue;
    const defVal = (rawDef as Record<string, unknown>).default;
    if (defVal !== undefined && defVal !== null) {
      resolved = resolved.split(`{${varName}}`).join(String(defVal));
    }
  }
  return resolved;
}

export function extractOpenApiServers(doc: Record<string, unknown>): ApiServerSpec[] {
  const seen = new Set<string>();
  const servers: ApiServerSpec[] = [];
  const pushServer = (rawUrl: string, desc?: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return;
    const normalized = trimmed === '/' ? '/' : trimmed.replace(/\/+$/u, '');
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    servers.push({
      url: normalized,
      ...(desc && desc.trim() ? { description: desc.trim() } : {}),
    });
  };

  // OpenAPI 3.x servers
  if (Array.isArray(doc.servers) && doc.servers.length > 0) {
    for (const rawItem of doc.servers) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
      const item = rawItem as Record<string, unknown>;
      if (typeof item.url !== 'string') continue;
      const resolvedUrl = substituteServerVariables(item.url, item.variables);
      const desc = typeof item.description === 'string' ? item.description : undefined;
      pushServer(resolvedUrl, desc);
    }
    if (servers.length > 0) return servers;
  }

  // Swagger 2.0 host + basePath
  if (typeof doc.host === 'string' && doc.host.trim()) {
    const rawSchemes = Array.isArray(doc.schemes)
      ? doc.schemes.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : [];
    const schemes = rawSchemes.length > 0 ? rawSchemes : ['https'];
    const rawBasePath = typeof doc.basePath === 'string' ? doc.basePath.trim() : '';
    const basePath = rawBasePath && !rawBasePath.startsWith('/') ? `/${rawBasePath}` : rawBasePath;
    for (const scheme of schemes) {
      pushServer(`${scheme.trim()}://${doc.host.trim()}${basePath}`);
    }
  }

  return servers;
}

function extractOpenApiBaseUrl(doc: Record<string, unknown>): string {
  const servers = extractOpenApiServers(doc);
  const firstUsable = servers.find((s) => s.url !== '/');
  return firstUsable ? firstUsable.url : '{{baseUrl}}';
}


function dereferenceSchema(
  raw: unknown,
  doc: Record<string, unknown>,
  seenRefs = new Set<string>(),
  depth = 0,
  knownSchemaNames?: ReadonlySet<string>,
): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  if (depth > 8) return raw as Record<string, unknown>;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.$ref === 'string') {
    const compName = extractRefSchemaName(obj.$ref);
    if (compName && knownSchemaNames?.has(compName)) {
      const preserved: Record<string, unknown> = { $ref: makeSchemaRef(compName) };
      for (const [k, v] of Object.entries(obj)) {
        if (k !== '$ref') {
          Object.defineProperty(preserved, k, { value: v, enumerable: true, writable: true, configurable: true });
        }
      }
      return preserved;
    }
    if (seenRefs.has(obj.$ref)) {
      return { type: 'object' };
    }
    const resolved = resolveSchemaRef(obj, doc);
    if (!resolved) return undefined;
    const nextSeen = new Set(seenRefs);
    nextSeen.add(obj.$ref);
    const derefed = dereferenceSchema(resolved, doc, nextSeen, depth + 1, knownSchemaNames);
    if (!derefed) return undefined;
    // Preserve OpenAPI 3.0/3.1 sibling metadata alongside $ref (e.g. description, nullable, example)
    const siblings: Record<string, unknown> = {};
    let hasSiblings = false;
    for (const [k, v] of Object.entries(obj)) {
      if (k !== '$ref') {
        siblings[k] = v;
        hasSiblings = true;
      }
    }
    return hasSiblings ? { ...derefed, ...siblings } : derefed;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  if (obj.properties && typeof obj.properties === 'object' && !Array.isArray(obj.properties)) {
    const nextProps: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj.properties as Record<string, unknown>)) {
      Object.defineProperty(nextProps, k, {
        value: dereferenceSchema(v, doc, seenRefs, depth + 1, knownSchemaNames) ?? v,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    out.properties = nextProps;
  }
  if (obj.items && typeof obj.items === 'object') {
    out.items = dereferenceSchema(obj.items, doc, seenRefs, depth + 1, knownSchemaNames) ?? obj.items;
  }
  if (obj.additionalProperties && typeof obj.additionalProperties === 'object') {
    out.additionalProperties =
      dereferenceSchema(obj.additionalProperties, doc, seenRefs, depth + 1, knownSchemaNames) ?? obj.additionalProperties;
  }
  for (const key of ['allOf', 'oneOf', 'anyOf'] as const) {
    if (Array.isArray(obj[key])) {
      out[key] = (obj[key] as unknown[]).map(
        (item) => dereferenceSchema(item, doc, seenRefs, depth + 1, knownSchemaNames) ?? item,
      );
    }
  }
  return out;
}

function sortStatusCodes(codes: string[]): string[] {
  const rank = (code: string): number => {
    if (code === '200') return 0;
    if (code === '201') return 1;
    if (/^2\d\d$/u.test(code)) return 10 + Number(code);
    if (/^3\d\d$/u.test(code)) return 1000 + Number(code);
    if (/^4\d\d$/u.test(code)) return 2000 + Number(code);
    if (/^5\d\d$/u.test(code)) return 3000 + Number(code);
    if (code === 'default') return 9000;
    return 9500;
  };
  return [...codes].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

function extractMediaExample(media: Record<string, unknown>): unknown {
  if (media.example !== undefined) return media.example;
  if (media.examples && typeof media.examples === 'object' && !Array.isArray(media.examples)) {
    for (const entry of Object.values(media.examples as Record<string, unknown>)) {
      if (entry && typeof entry === 'object' && (entry as Record<string, unknown>).value !== undefined) {
        return (entry as Record<string, unknown>).value;
      }
    }
  }
  return undefined;
}

function extractResponsesMeta(
  operation: Record<string, unknown>,
  doc: Record<string, unknown>,
  knownSchemaNames?: ReadonlySet<string>,
): { responses: EndpointResponseDoc[]; primarySchema?: Record<string, unknown> } {
  const responsesRaw = operation.responses;
  if (!responsesRaw || typeof responsesRaw !== 'object') {
    return { responses: [] };
  }
  const respMap = responsesRaw as Record<string, unknown>;
  const sortedKeys = sortStatusCodes(Object.keys(respMap));
  const responses: EndpointResponseDoc[] = [];

  for (const statusCode of sortedKeys) {
    const rawResp = resolveSchemaRef(respMap[statusCode], doc) ?? (respMap[statusCode] as Record<string, unknown>);
    if (!rawResp || typeof rawResp !== 'object') continue;

    const description = typeof rawResp.description === 'string' && rawResp.description.trim()
      ? rawResp.description.trim()
      : undefined;

    let contentType: string | undefined;
    let schema: Record<string, unknown> | undefined;
    let example: unknown;

    // OpenAPI 3.x: responses[code].content[mediaType].schema
    const content = rawResp.content;
    if (content && typeof content === 'object' && !Array.isArray(content)) {
      const contentMap = content as Record<string, unknown>;
      const entries = Object.entries(contentMap);
      const picked =
        entries.find(([k]) => k.toLowerCase() === 'application/json') ??
        entries.find(([k]) => k.toLowerCase().includes('json')) ??
        entries[0];
      if (picked && picked[1] && typeof picked[1] === 'object') {
        contentType = picked[0];
        const media = picked[1] as Record<string, unknown>;
        schema = dereferenceSchema(media.schema, doc, new Set(), 0, knownSchemaNames);
        example = extractMediaExample(media);
      }
    } else if (rawResp.schema) {
      // Swagger 2.0: responses[code].schema
      const produces = Array.isArray(operation.produces)
        ? operation.produces
        : Array.isArray(doc.produces)
          ? doc.produces
          : [];
      contentType =
        (produces.find((p): p is string => typeof p === 'string' && p.includes('json')) ??
          (typeof produces[0] === 'string' ? produces[0] : undefined)) ||
        'application/json';
      schema = dereferenceSchema(rawResp.schema, doc, new Set(), 0, knownSchemaNames);
      if (rawResp.examples && typeof rawResp.examples === 'object') {
        const exMap = rawResp.examples as Record<string, unknown>;
        example = exMap[contentType] ?? Object.values(exMap)[0];
      }
    }

    responses.push({
      statusCode,
      ...(description ? { description } : {}),
      ...(contentType ? { contentType } : {}),
      ...(schema ? { schema } : {}),
      ...(example !== undefined ? { example } : {}),
    });
  }

  const primary =
    responses.find((r) => r.statusCode === '200' && r.schema) ??
    responses.find((r) => r.statusCode === '201' && r.schema) ??
    responses.find((r) => /^2\d\d$/u.test(r.statusCode) && r.schema) ??
    responses.find((r) => r.statusCode === 'default' && r.schema);

  return { responses, primarySchema: primary?.schema };
}

function formatParamType(schema: Record<string, unknown> | undefined, param: Record<string, unknown>): {
  type: string;
  format?: string;
  enumValues?: string[];
  defaultValue?: string;
} {
  const rawType = typeof schema?.type === 'string'
    ? schema.type
    : Array.isArray(schema?.type)
      ? (schema.type as unknown[]).filter((t): t is string => typeof t === 'string').join(' | ')
      : typeof param.type === 'string'
        ? param.type
        : 'string';

  let type = rawType;
  if (rawType === 'array') {
    const items = schema?.items && typeof schema.items === 'object'
      ? (schema.items as Record<string, unknown>)
      : param.items && typeof param.items === 'object'
        ? (param.items as Record<string, unknown>)
        : undefined;
    const itemType = typeof items?.type === 'string' ? items.type : 'any';
    type = `array<${itemType}>`;
  }

  const format =
    typeof schema?.format === 'string'
      ? schema.format
      : typeof param.format === 'string'
        ? param.format
        : undefined;

  const rawEnum = Array.isArray(schema?.enum)
    ? schema.enum
    : Array.isArray(param.enum)
      ? param.enum
      : undefined;
  const enumValues = rawEnum && rawEnum.length > 0 ? rawEnum.slice(0, 12).map((v) => String(v)) : undefined;

  const rawDefault = schema?.default !== undefined ? schema.default : param.default;
  const defaultValue = rawDefault !== undefined ? String(rawDefault) : undefined;

  return { type, format, enumValues, defaultValue };
}

function extractSecurityDocs(
  operation: Record<string, unknown>,
  doc: Record<string, unknown>,
): { securityDocs: EndpointSecurityDoc[]; inferredAuth: AuthConfig } {
  const rawSecurity = Array.isArray(operation.security)
    ? operation.security
    : Array.isArray(doc.security)
      ? doc.security
      : [];
  if (rawSecurity.length === 0) {
    return { securityDocs: [], inferredAuth: { type: 'none' } };
  }

  const components =
    doc.components && typeof doc.components === 'object'
      ? (doc.components as Record<string, unknown>)
      : undefined;
  const schemesMap = (
    (components?.securitySchemes && typeof components.securitySchemes === 'object'
      ? components.securitySchemes
      : doc.securityDefinitions && typeof doc.securityDefinitions === 'object'
        ? doc.securityDefinitions
        : {}) as Record<string, unknown>
  );

  const seenNames = new Set<string>();
  const securityDocs: EndpointSecurityDoc[] = [];
  let inferredAuth: AuthConfig = { type: 'none' };

  for (const reqItem of rawSecurity) {
    if (!reqItem || typeof reqItem !== 'object' || Array.isArray(reqItem)) continue;
    for (const [schemeName, rawScopes] of Object.entries(reqItem as Record<string, unknown>)) {
      if (seenNames.has(schemeName)) continue;
      seenNames.add(schemeName);

      const rawScheme =
        resolveSchemaRef(schemesMap[schemeName], doc) ??
        (schemesMap[schemeName] as Record<string, unknown> | undefined);
      const scopes = Array.isArray(rawScopes)
        ? rawScopes.filter((s): s is string => typeof s === 'string' && s.length > 0)
        : undefined;

      if (!rawScheme || typeof rawScheme !== 'object') {
        securityDocs.push({
          name: schemeName,
          type: 'other',
          ...(scopes && scopes.length > 0 ? { scopes } : {}),
        });
        continue;
      }

      const rawType = String(rawScheme.type ?? '').trim();
      const desc =
        typeof rawScheme.description === 'string' && rawScheme.description.trim()
          ? rawScheme.description.trim()
          : undefined;

      if (rawType === 'http') {
        const scheme = typeof rawScheme.scheme === 'string' ? rawScheme.scheme.toLowerCase() : 'bearer';
        const bearerFormat = typeof rawScheme.bearerFormat === 'string' ? rawScheme.bearerFormat : undefined;
        securityDocs.push({
          name: schemeName,
          type: 'http',
          scheme,
          ...(bearerFormat ? { bearerFormat } : {}),
          in: 'header',
          paramName: 'Authorization',
          ...(desc ? { description: desc } : {}),
        });
        if (inferredAuth.type === 'none') {
          if (scheme === 'bearer') inferredAuth = { type: 'bearer', token: '' };
          else if (scheme === 'basic') inferredAuth = { type: 'basic', username: '', password: '' };
        }
      } else if (rawType === 'basic') {
        // Swagger 2.0 basic auth
        securityDocs.push({
          name: schemeName,
          type: 'http',
          scheme: 'basic',
          in: 'header',
          paramName: 'Authorization',
          ...(desc ? { description: desc } : {}),
        });
        if (inferredAuth.type === 'none') {
          inferredAuth = { type: 'basic', username: '', password: '' };
        }
      } else if (rawType === 'apiKey') {
        const whereRaw = String(rawScheme.in ?? 'header').toLowerCase();
        const where: 'header' | 'query' | 'cookie' =
          whereRaw === 'query' || whereRaw === 'cookie' ? whereRaw : 'header';
        const paramName = typeof rawScheme.name === 'string' && rawScheme.name.trim()
          ? rawScheme.name.trim()
          : 'X-API-Key';
        securityDocs.push({
          name: schemeName,
          type: 'apiKey',
          in: where,
          paramName,
          ...(desc ? { description: desc } : {}),
        });
        if (inferredAuth.type === 'none' && (where === 'header' || where === 'query')) {
          inferredAuth = { type: 'apikey', key: paramName, value: '', in: where };
        }
      } else if (rawType === 'oauth2' || rawType === 'openIdConnect') {
        securityDocs.push({
          name: schemeName,
          type: rawType,
          scheme: 'bearer',
          in: 'header',
          paramName: 'Authorization',
          ...(desc ? { description: desc } : {}),
          ...(scopes && scopes.length > 0 ? { scopes } : {}),
        });
        if (inferredAuth.type === 'none') {
          inferredAuth = { type: 'bearer', token: '' };
        }
      } else {
        securityDocs.push({
          name: schemeName,
          type: 'other',
          ...(desc ? { description: desc } : {}),
          ...(scopes && scopes.length > 0 ? { scopes } : {}),
        });
      }
    }
  }

  return { securityDocs, inferredAuth };
}

export function importOpenApiDocument(
  rawOrDoc: string | Record<string, unknown>,
  origin = 'openapi',
  sourceKind: EndpointSourceMeta['kind'] = 'openapi',
): ApiCollection {
  const doc = typeof rawOrDoc === 'string' ? parseStructuredDocument(rawOrDoc) : rawOrDoc;
  const isOpenApi3 = typeof doc.openapi === 'string';
  const isSwagger2 = typeof doc.swagger === 'string';
  if (!isOpenApi3 && !isSwagger2) {
    throw new Error('Not a valid OpenAPI 3.x or Swagger 2.0 specification.');
  }

  const info = (doc.info && typeof doc.info === 'object' ? doc.info : {}) as Record<string, unknown>;
  const title = typeof info.title === 'string' && info.title.trim() ? info.title.trim() : 'OpenAPI Collection';
  const version = typeof info.version === 'string' && info.version.trim() ? info.version.trim() : undefined;
  const description = typeof info.description === 'string' && info.description.trim() ? info.description.trim() : undefined;
  const servers = extractOpenApiServers(doc);
  const baseUrl = extractOpenApiBaseUrl(doc);
  const now = new Date().toISOString();

  const folderMap = new Map<string, ApiFolder>();
  const collectionId = makeId('col', `${sourceKind}:${origin}:${title}`);
  const rawSchemasSource =
    (doc.components &&
    typeof doc.components === 'object' &&
    !Array.isArray(doc.components) &&
    (doc.components as Record<string, unknown>).schemas &&
    typeof (doc.components as Record<string, unknown>).schemas === 'object' &&
    !Array.isArray((doc.components as Record<string, unknown>).schemas)
      ? ((doc.components as Record<string, unknown>).schemas as Record<string, unknown>)
      : doc.definitions && typeof doc.definitions === 'object' && !Array.isArray(doc.definitions)
        ? (doc.definitions as Record<string, unknown>)
        : null);

  const knownSchemaNames = new Set<string>();
  if (rawSchemasSource) {
    for (const [schemaName, rawSchema] of Object.entries(rawSchemasSource)) {
      if (schemaName.trim() && rawSchema && typeof rawSchema === 'object' && !Array.isArray(rawSchema)) {
        knownSchemaNames.add(schemaName);
      }
    }
  }

  const dataModels: ApiDataModel[] = [];
  if (rawSchemasSource) {
    for (const schemaName of knownSchemaNames) {
      const rawSchema = rawSchemasSource[schemaName] as Record<string, unknown>;
      const normalized =
        dereferenceSchema(rawSchema, doc, new Set([makeSchemaRef(schemaName)]), 0, knownSchemaNames) ??
        rawSchema;
      const folderPath =
        typeof rawSchema['x-apifox-folder'] === 'string' && rawSchema['x-apifox-folder'].trim()
          ? rawSchema['x-apifox-folder'].trim()
          : undefined;
      const schemaDesc =
        typeof rawSchema.description === 'string' && rawSchema.description.trim()
          ? rawSchema.description.trim()
          : undefined;
      dataModels.push({
        id: makeId('schema', `${collectionId}:${schemaName}`),
        collectionId,
        name: schemaName,
        ...(folderPath ? { folderPath } : {}),
        ...(schemaDesc ? { description: schemaDesc } : {}),
        schema: normalized,
        source: {
          kind: sourceKind,
          origin,
          externalId: `${sourceKind}:${origin}:schema:${schemaName}`,
          syncedAt: now,
        },
        updatedAt: now,
      });
    }
  }

  const endpoints: ApiEndpoint[] = [];
  const paths = (doc.paths && typeof doc.paths === 'object' ? doc.paths : {}) as Record<string, unknown>;

  for (const [pathKey, rawPathItem] of Object.entries(paths)) {
    if (!rawPathItem || typeof rawPathItem !== 'object') continue;
    const pathItem = rawPathItem as Record<string, unknown>;
    const pathLevelParams = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];

    for (const methodKey of Object.keys(pathItem)) {
      const upper = methodKey.toUpperCase();
      if (!METHOD_SET.has(upper)) continue;
      const op = pathItem[methodKey];
      if (!op || typeof op !== 'object') continue;
      const operation = op as Record<string, unknown>;

      const tags = Array.isArray(operation.tags)
        ? operation.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : [];
      let folderId: string | null = null;
      if (tags.length > 0) {
        const tagName = tags[0]!;
        if (!folderMap.has(tagName)) {
          folderMap.set(tagName, {
            id: makeId('fld', `${origin}:${tagName}`),
            name: tagName,
            parentId: null,
            source: { kind: sourceKind, origin, externalId: `tag:${tagName}`, syncedAt: now },
          });
        }
        folderId = folderMap.get(tagName)!.id;
      }

      // Deduplicate parameters by (in, name): operation-level overrides path-level
      const dedupedParamsMap = new Map<string, Record<string, unknown>>();
      const rawBodyParams: Record<string, unknown>[] = [];
      for (const rawParam of [
        ...pathLevelParams,
        ...(Array.isArray(operation.parameters) ? operation.parameters : []),
      ]) {
        const param = resolveSchemaRef(rawParam, doc) ?? (rawParam as Record<string, unknown>);
        if (!param || typeof param !== 'object') continue;
        const pIn = String(param.in ?? '').toLowerCase();
        const pName = typeof param.name === 'string' ? param.name : '';
        if (pIn === 'body') {
          rawBodyParams.push(param);
        } else if (pName) {
          dedupedParamsMap.set(`${pIn}:${pName}`, param);
        }
      }

      const pathParams: KeyValueRow[] = [];
      const queryParams: KeyValueRow[] = [];
      const headers: KeyValueRow[] = [];
      const parameterDocs: EndpointParameterDoc[] = [];
      let requestSchema: Record<string, unknown> | undefined;
      let requestBodyContentType: string | undefined;
      let requestBodyDescription: string | undefined;
      let requestBodyRequired: boolean | undefined;
      let body: BodyConfig = { mode: 'none', content: '' };

      for (const param of dedupedParamsMap.values()) {
        const pIn = String(param.in ?? '').toLowerCase();
        const pName = typeof param.name === 'string' ? param.name : '';
        const pDesc = typeof param.description === 'string' && param.description.trim()
          ? param.description.trim()
          : undefined;
        const pRequired = pIn === 'path' ? true : Boolean(param.required);
        const pSchema = dereferenceSchema(param.schema, doc);
        const { type, format, enumValues, defaultValue } = formatParamType(pSchema, param);
        const exampleVal =
          param.example !== undefined
            ? String(param.example)
            : pSchema?.example !== undefined
              ? String(pSchema.example)
              : defaultValue !== undefined
                ? defaultValue
                : '';

        if (pIn === 'path' || pIn === 'query' || pIn === 'header' || pIn === 'cookie') {
          parameterDocs.push({
            name: pName,
            in: pIn as EndpointParameterLocation,
            required: pRequired,
            type,
            ...(format ? { format } : {}),
            ...(pDesc ? { description: pDesc } : {}),
            ...(exampleVal ? { example: exampleVal } : {}),
            ...(defaultValue !== undefined ? { defaultValue } : {}),
            ...(enumValues ? { enum: enumValues } : {}),
            ...(param.deprecated === true ? { deprecated: true } : {}),
          });
        }

        if (pIn === 'path' && pName) {
          pathParams.push(kvRow(pName, exampleVal, true, pDesc, true));
        } else if (pIn === 'query' && pName) {
          queryParams.push(kvRow(pName, exampleVal, pRequired || Boolean(exampleVal), pDesc, pRequired));
        } else if (pIn === 'header' && pName) {
          headers.push(kvRow(pName, exampleVal, pRequired || Boolean(exampleVal), pDesc, pRequired));
        }
      }

      // Swagger 2.0 body parameter
      for (const param of rawBodyParams) {
        if (!param.schema) continue;
        const resolvedBodySchema = dereferenceSchema(param.schema, doc, new Set(), 0, knownSchemaNames);
        if (resolvedBodySchema) {
          requestSchema = resolvedBodySchema;
          requestBodyContentType = 'application/json';
          if (typeof param.description === 'string' && param.description.trim()) {
            requestBodyDescription = param.description.trim();
          }
          if (param.required === true) requestBodyRequired = true;
          const example = generateExampleFromSchema(resolvedBodySchema, doc);
          body = { mode: 'json', content: JSON.stringify(example, null, 2) };
        }
      }

      // OpenAPI 3.x requestBody
      if (operation.requestBody) {
        const reqBody =
          resolveSchemaRef(operation.requestBody, doc) ??
          (operation.requestBody as Record<string, unknown>);
        if (typeof reqBody?.description === 'string' && reqBody.description.trim()) {
          requestBodyDescription = reqBody.description.trim();
        }
        if (reqBody?.required === true) {
          requestBodyRequired = true;
        }
        const content = reqBody?.content;
        if (content && typeof content === 'object' && !Array.isArray(content)) {
          const contentMap = content as Record<string, unknown>;
          const entries = Object.entries(contentMap);
          const jsonEntry =
            entries.find(([k]) => k.toLowerCase() === 'application/json') ??
            entries.find(([k]) => k.toLowerCase().includes('json'));
          const formEntry = entries.find(([k]) => k.toLowerCase() === 'application/x-www-form-urlencoded');
          const multipartEntry = entries.find(([k]) => k.toLowerCase() === 'multipart/form-data');
          const binaryEntry = entries.find(([k]) => k.toLowerCase() === 'application/octet-stream');
          if (jsonEntry && jsonEntry[1] && typeof jsonEntry[1] === 'object') {
            requestBodyContentType = jsonEntry[0];
            const media = jsonEntry[1] as Record<string, unknown>;
            const resolvedSchema = dereferenceSchema(media.schema, doc, new Set(), 0, knownSchemaNames);
            if (resolvedSchema) {
              requestSchema = resolvedSchema;
            }
            const mediaExample = extractMediaExample(media);
            const example =
              mediaExample !== undefined
                ? mediaExample
                : resolvedSchema
                  ? generateExampleFromSchema(resolvedSchema, doc)
                  : {};
            body = { mode: 'json', content: JSON.stringify(example, null, 2) };
          } else if (formEntry && formEntry[1] && typeof formEntry[1] === 'object') {
            requestBodyContentType = formEntry[0];
            const media = formEntry[1] as Record<string, unknown>;
            const resolvedSchema = dereferenceSchema(media.schema, doc, new Set(), 0, knownSchemaNames);
            if (resolvedSchema) {
              requestSchema = resolvedSchema;
            }
            const props =
              resolvedSchema?.properties && typeof resolvedSchema.properties === 'object'
                ? (resolvedSchema.properties as Record<string, unknown>)
                : {};
            body = {
              mode: 'form-urlencoded',
              content: '',
              formRows: Object.keys(props).map((k) => kvRow(k, '')),
            };
          } else if (multipartEntry && multipartEntry[1] && typeof multipartEntry[1] === 'object') {
            requestBodyContentType = multipartEntry[0];
            const media = multipartEntry[1] as Record<string, unknown>;
            const resolvedSchema = dereferenceSchema(media.schema, doc, new Set(), 0, knownSchemaNames);
            if (resolvedSchema) {
              requestSchema = resolvedSchema;
            }
            const props =
              resolvedSchema?.properties && typeof resolvedSchema.properties === 'object'
                ? (resolvedSchema.properties as Record<string, unknown>)
                : {};
            body = {
              mode: 'form-data',
              content: '',
              formDataRows: Object.entries(props).map(([k, propSchema], idx) => {
                const ps = (propSchema && typeof propSchema === 'object' ? propSchema : {}) as Record<string, unknown>;
                const isFile =
                  ps.format === 'binary' ||
                  ps.format === 'byte' ||
                  ps.contentMediaType !== undefined;
                return {
                  id: `fd-${idx}-${k}`,
                  key: k,
                  fieldType: isFile ? 'file' : 'text',
                  value: isFile ? '' : ps.example !== undefined ? String(ps.example) : '',
                  enabled: true,
                  ...(typeof ps.description === 'string' && ps.description.trim()
                    ? { description: ps.description.trim() }
                    : {}),
                };
              }),
            };
          } else if (binaryEntry && binaryEntry[1] && typeof binaryEntry[1] === 'object') {
            requestBodyContentType = binaryEntry[0];
            const media = binaryEntry[1] as Record<string, unknown>;
            const resolvedSchema = dereferenceSchema(media.schema, doc, new Set(), 0, knownSchemaNames);
            if (resolvedSchema) {
              requestSchema = resolvedSchema;
            }
            body = {
              mode: 'binary',
              content: '',
              binary: { mimeType: 'application/octet-stream' },
            };
          } else if (entries[0] && entries[0][1] && typeof entries[0][1] === 'object') {
            requestBodyContentType = entries[0][0];
            const media = entries[0][1] as Record<string, unknown>;
            const resolvedSchema = dereferenceSchema(media.schema, doc, new Set(), 0, knownSchemaNames);
            if (resolvedSchema) {
              requestSchema = resolvedSchema;
            }
          }
        }
      }

      const { responses: responseDocs, primarySchema: responseSchema } = extractResponsesMeta(operation, doc, knownSchemaNames);
      const { securityDocs, inferredAuth } = extractSecurityDocs(operation, doc);
      const operationId = typeof operation.operationId === 'string' ? operation.operationId : undefined;
      const summary =
        (typeof operation.summary === 'string' && operation.summary.trim()) ||
        operationId ||
        `${upper} ${pathKey}`;
      const normalizedPath = pathKey.startsWith('/') ? pathKey : `/${pathKey}`;
      const externalId = operationId ? `op:${operationId}` : `${upper}:${normalizedPath}`;

      const docMeta: EndpointDocMeta = {
        ...(operation.deprecated === true ? { deprecated: true } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        ...(requestBodyContentType ? { requestBodyContentType } : {}),
        ...(requestBodyDescription ? { requestBodyDescription } : {}),
        ...(requestBodyRequired ? { requestBodyRequired } : {}),
        ...(parameterDocs.length > 0 ? { parameters: parameterDocs } : {}),
        ...(responseDocs.length > 0 ? { responses: responseDocs } : {}),
        ...(securityDocs.length > 0 ? { security: securityDocs } : {}),
      };

      endpoints.push(
        createEmptyEndpoint({
          id: makeId('ep', `${origin}:${externalId}`),
          name: summary,
          folderId,
          method: upper as HttpMethod,
          url: `${baseUrl}${normalizedPath}`,
          description: typeof operation.description === 'string' ? operation.description.trim() : undefined,
          ...(pathParams.length > 0 ? { pathParams } : {}),
          params: queryParams,
          headers,
          auth: inferredAuth,
          body,
          requestSchema,
          responseSchema,
          docMeta: Object.keys(docMeta).length > 0 ? docMeta : undefined,
          source: {
            kind: sourceKind,
            origin,
            externalId,
            operationId,
            syncedAt: now,
          },
          updatedAt: now,
        }),
      );
    }
  }

  return {
    id: collectionId,
    name: title,
    ...(version ? { version } : {}),
    description,
    ...(servers.length > 0 ? { servers } : {}),
    folders: [...folderMap.values()],
    endpoints,
    ...(dataModels.length > 0 ? { schemas: dataModels } : {}),
    source: {
      kind: sourceKind,
      origin,
      externalId: `${sourceKind}:${origin}`,
      syncedAt: now,
    },
    updatedAt: now,
  };
}

/* ── 4. Postman Collection v2.1 Importer ── */

function extractPostmanAuth(rawAuth: unknown): AuthConfig {
  if (!rawAuth || typeof rawAuth !== 'object') return { type: 'none' };
  const auth = rawAuth as Record<string, unknown>;
  const type = String(auth.type ?? '').toLowerCase();
  const list = Array.isArray(auth[type]) ? (auth[type] as Array<Record<string, unknown>>) : [];
  const getVal = (k: string): string => {
    const found = list.find((item) => item?.key === k);
    return found && typeof found.value === 'string' ? found.value : '';
  };
  if (type === 'bearer') return { type: 'bearer', token: getVal('token') };
  if (type === 'basic') return { type: 'basic', username: getVal('username'), password: getVal('password') };
  if (type === 'apikey') {
    const where = getVal('in') === 'query' ? 'query' : 'header';
    return { type: 'apikey', key: getVal('key') || 'X-API-Key', value: getVal('value'), in: where };
  }
  return { type: 'none' };
}

export function importPostmanCollection(
  rawOrDoc: string | Record<string, unknown>,
  origin = 'postman',
): ApiCollection {
  const doc = typeof rawOrDoc === 'string' ? parseStructuredDocument(rawOrDoc) : rawOrDoc;
  const info = (doc.info && typeof doc.info === 'object' ? doc.info : {}) as Record<string, unknown>;
  if (!Array.isArray(doc.item)) {
    throw new Error('Not a valid Postman Collection v2.1 document (missing "item" array).');
  }

  const name = typeof info.name === 'string' && info.name.trim() ? info.name.trim() : 'Postman Collection';
  const description = typeof info.description === 'string' ? info.description : undefined;
  const now = new Date().toISOString();
  const folders: ApiFolder[] = [];
  const endpoints: ApiEndpoint[] = [];

  function walkItems(items: unknown[], parentFolderId: string | null, pathPrefix: string): void {
    for (let i = 0; i < items.length; i++) {
      const raw = items[i];
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const itemName = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `Item ${i + 1}`;
      const itemPath = `${pathPrefix}/${itemName}`;

      if (Array.isArray(item.item)) {
        const folderId = makeId('fld', `${origin}:${itemPath}`);
        folders.push({
          id: folderId,
          name: itemName,
          parentId: parentFolderId,
          source: { kind: 'postman', origin, externalId: `folder:${itemPath}`, syncedAt: now },
        });
        walkItems(item.item, folderId, itemPath);
        continue;
      }

      if (!item.request || typeof item.request !== 'object') continue;
      const req = item.request as Record<string, unknown>;
      const method = normalizeMethod(typeof req.method === 'string' ? req.method : 'GET');
      let url = '';
      const pathParams: KeyValueRow[] = [];
      const params: KeyValueRow[] = [];
      if (typeof req.url === 'string') {
        url = req.url;
      } else if (req.url && typeof req.url === 'object') {
        const urlObj = req.url as Record<string, unknown>;
        url = typeof urlObj.raw === 'string' ? urlObj.raw : '';
        if (Array.isArray(urlObj.variable)) {
          for (const v of urlObj.variable) {
            if (!v || typeof v !== 'object') continue;
            const vObj = v as Record<string, unknown>;
            if (typeof vObj.key === 'string' && vObj.key.trim()) {
              const desc = typeof vObj.description === 'string' ? vObj.description : undefined;
              pathParams.push(kvRow(vObj.key.trim(), String(vObj.value ?? ''), vObj.disabled !== true, desc, true));
            }
          }
        }
        if (Array.isArray(urlObj.query)) {
          for (const q of urlObj.query) {
            if (!q || typeof q !== 'object') continue;
            const qObj = q as Record<string, unknown>;
            if (typeof qObj.key === 'string') {
              params.push(kvRow(qObj.key, String(qObj.value ?? ''), qObj.disabled !== true));
            }
          }
          // Strip query from raw url to avoid duplication
          const qIdx = url.indexOf('?');
          if (qIdx >= 0) url = url.slice(0, qIdx);
        }
      }

      const headers: KeyValueRow[] = [];
      if (Array.isArray(req.header)) {
        for (const h of req.header) {
          if (!h || typeof h !== 'object') continue;
          const hObj = h as Record<string, unknown>;
          if (typeof hObj.key === 'string') {
            headers.push(kvRow(hObj.key, String(hObj.value ?? ''), hObj.disabled !== true));
          }
        }
      }

      let body: BodyConfig = { mode: 'none', content: '' };
      if (req.body && typeof req.body === 'object') {
        const b = req.body as Record<string, unknown>;
        if (b.mode === 'raw' && typeof b.raw === 'string') {
          const lang =
            (b.options as Record<string, Record<string, unknown>> | undefined)?.raw?.language;
          body = { mode: lang === 'json' || b.raw.trim().startsWith('{') ? 'json' : 'text', content: b.raw };
        } else if (b.mode === 'urlencoded' && Array.isArray(b.urlencoded)) {
          const rows: KeyValueRow[] = [];
          for (const entry of b.urlencoded) {
            if (!entry || typeof entry !== 'object') continue;
            const e = entry as Record<string, unknown>;
            if (typeof e.key === 'string') {
              rows.push(kvRow(e.key, String(e.value ?? ''), e.disabled !== true));
            }
          }
          body = { mode: 'form-urlencoded', content: '', formRows: rows };
        }
      }

      endpoints.push(
        createEmptyEndpoint({
          id: makeId('ep', `${origin}:${itemPath}:${method}:${url}`),
          name: itemName,
          folderId: parentFolderId,
          method,
          url,
          description: typeof req.description === 'string' ? req.description : undefined,
          ...(pathParams.length > 0 ? { pathParams } : {}),
          params,
          headers,
          auth: extractPostmanAuth(req.auth),
          body,
          source: {
            kind: 'postman',
            origin,
            externalId: `${itemPath}:${method}`,
            syncedAt: now,
          },
          updatedAt: now,
        }),
      );
    }
  }

  walkItems(doc.item, null, name);

  return {
    id: makeId('col', `postman:${origin}:${name}`),
    name,
    description,
    folders,
    endpoints,
    source: { kind: 'postman', origin, externalId: `postman:${origin}`, syncedAt: now },
    updatedAt: now,
  };
}

export function autoImportSpec(
  rawText: string,
  origin = 'import',
): { kind: 'curl'; endpoint: ApiEndpoint } | { kind: 'openapi' | 'postman'; collection: ApiCollection } {
  const trimmed = rawText.trim();
  if (/^curl\s+/iu.test(trimmed)) {
    return { kind: 'curl', endpoint: parseCurlCommand(trimmed) };
  }
  const doc = parseStructuredDocument(trimmed);
  if (typeof doc.openapi === 'string' || typeof doc.swagger === 'string') {
    return { kind: 'openapi', collection: importOpenApiDocument(doc, origin, 'openapi') };
  }
  if (Array.isArray(doc.item) && doc.info && typeof doc.info === 'object') {
    return { kind: 'postman', collection: importPostmanCollection(doc, origin) };
  }
  throw new Error('Unsupported format. Expected cURL, OpenAPI 3.0, Swagger 2.0, or Postman v2.1 (JSON/YAML).');
}

/* ── 5. Idempotent Collection Merge (for Workspace Scan & Apifox Sync) ── */

export function getEndpointMergeKey(ep: ApiEndpoint): string {
  return ep.source?.externalId ?? `${ep.method}:${redactUrl(ep.url)}`;
}

function assignUniqueEndpointMergeKeys(
  endpoints: readonly ApiEndpoint[],
): Array<{ endpoint: ApiEndpoint; key: string }> {
  const counts = new Map<string, number>();
  return endpoints.map((endpoint) => {
    const base = getEndpointMergeKey(endpoint);
    const seen = (counts.get(base) ?? 0) + 1;
    counts.set(base, seen);
    return {
      endpoint,
      key: seen === 1 ? base : `${base}#${seen}`,
    };
  });
}

export function mergeImportedCollection(
  existingCollections: readonly ApiCollection[],
  incoming: ApiCollection,
  options?: { preserveUnmatched?: boolean },
): { collections: ApiCollection[]; added: number; updated: number; collectionId: string } {
  const matchIdx = existingCollections.findIndex(
    (c) =>
      c.id === incoming.id ||
      (incoming.source?.externalId &&
        c.source?.externalId &&
        c.source.externalId === incoming.source.externalId &&
        c.source.kind === incoming.source.kind),
  );

  if (matchIdx === -1) {
    return {
      collections: [...existingCollections, incoming],
      added: incoming.endpoints.length,
      updated: 0,
      collectionId: incoming.id,
    };
  }

  const current = existingCollections[matchIdx]!;
  const existingByExternal = new Map<string, ApiEndpoint>();
  for (const ep of current.endpoints) {
    existingByExternal.set(getEndpointMergeKey(ep), ep);
  }

  let added = 0;
  let updated = 0;
  const mergedEndpoints: ApiEndpoint[] = [];
  const seenKeys = new Set<string>();

  for (const incEp of incoming.endpoints) {
    const key = getEndpointMergeKey(incEp);
    seenKeys.add(key);
    const prev = existingByExternal.get(key);
    if (!prev) {
      added += 1;
      mergedEndpoints.push(incEp);
    } else {
      updated += 1;
      // Preserve user-authored assertions, extractions, and auth if incoming doesn't define them
      mergedEndpoints.push({
        ...incEp,
        id: prev.id,
        assertions: prev.assertions.length > 0 ? prev.assertions : incEp.assertions,
        extractions: prev.extractions.length > 0 ? prev.extractions : incEp.extractions,
        auth: prev.auth.type !== 'none' ? prev.auth : incEp.auth,
        docMeta: incEp.docMeta ?? prev.docMeta,
      });
    }
  }

  // Keep manually added endpoints (or all unmatched existing endpoints during selective merge)
  const preserveUnmatched = Boolean(options?.preserveUnmatched);
  for (const prev of current.endpoints) {
    const key = getEndpointMergeKey(prev);
    if (!seenKeys.has(key) && (preserveUnmatched || prev.source?.kind === 'manual')) {
      mergedEndpoints.push(prev);
    }
  }

  // Merge folders by externalId or id
  const folderMap = new Map<string, ApiFolder>();
  for (const f of current.folders) {
    folderMap.set(f.source?.externalId ?? f.id, f);
  }
  for (const f of incoming.folders) {
    folderMap.set(f.source?.externalId ?? f.id, f);
  }

  // Merge data models (components.schemas) by name, preserving existing model IDs and manual models
  const currentSchemas = current.schemas ?? [];
  const incomingSchemas = incoming.schemas ?? [];
  let mergedSchemas = currentSchemas;
  if (incomingSchemas.length > 0) {
    const byName = new Map<string, typeof currentSchemas[number]>();
    for (const m of currentSchemas) {
      byName.set(m.name, m);
    }
    const nextSchemas: typeof currentSchemas[number][] = [];
    const seenSchemaNames = new Set<string>();
    for (const incModel of incomingSchemas) {
      seenSchemaNames.add(incModel.name);
      const prev = byName.get(incModel.name);
      if (prev) {
        nextSchemas.push({
          ...incModel,
          id: prev.id,
          collectionId: current.id,
        });
      } else {
        nextSchemas.push({
          ...incModel,
          collectionId: current.id,
        });
      }
    }
    for (const prev of currentSchemas) {
      if (!seenSchemaNames.has(prev.name)) {
        nextSchemas.push(prev);
      }
    }
    mergedSchemas = nextSchemas;
  }

  const mergedCollection: ApiCollection = {
    ...current,
    name: incoming.name,
    version: incoming.version ?? current.version,
    description: incoming.description ?? current.description,
    servers: incoming.servers && incoming.servers.length > 0 ? incoming.servers : current.servers,
    folders: [...folderMap.values()],
    endpoints: mergedEndpoints,
    ...(mergedSchemas.length > 0 ? { schemas: mergedSchemas } : {}),
    source: incoming.source ?? current.source,
    updatedAt: incoming.updatedAt,
  };

  const next = [...existingCollections];
  next[matchIdx] = mergedCollection;
  return {
    collections: next,
    added,
    updated,
    collectionId: mergedCollection.id,
  };
}

/* ── Environment Import (.env & Postman Environment JSON) ── */

export interface ParsedEnvImportVariable {
  key: string;
  value: string;
  enabled: boolean;
  secret: boolean;
}

export interface ParsedEnvImportResult {
  name?: string;
  format: 'dotenv' | 'postman';
  variables: ParsedEnvImportVariable[];
}

export function parseEnvironmentImport(rawText: string): ParsedEnvImportResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Environment import content is empty.');
  }

  // Try Postman Environment JSON first
  if (trimmed.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('Invalid JSON format for Postman Environment.');
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as Record<string, unknown>).values)
    ) {
      const obj = parsed as Record<string, unknown>;
      const rawValues = obj.values as unknown[];
      const variables: ParsedEnvImportVariable[] = [];
      for (const entry of rawValues) {
        if (!entry || typeof entry !== 'object') continue;
        const rec = entry as Record<string, unknown>;
        const key = typeof rec.key === 'string' ? rec.key.trim() : '';
        if (!key) continue;
        const rawVal = rec.value === undefined || rec.value === null ? '' : String(rec.value);
        const isRedactedSentinel = rawVal.trim() === REDACTED_VALUE;
        const isTemplateRef = /^\{\{[^}]+\}\}$/.test(rawVal.trim());
        const secret =
          rec.type === 'secret' ||
          isRedactedSentinel ||
          (isSensitiveEnvKey(key) && !isTemplateRef);
        variables.push({
          key,
          value: isRedactedSentinel ? '' : rawVal,
          enabled: rec.enabled !== false,
          secret,
        });
      }
      if (variables.length === 0) {
        throw new Error('No valid variables found in Postman Environment JSON.');
      }
      return {
        name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : undefined,
        format: 'postman',
        variables,
      };
    }
    throw new Error('JSON object is not a valid Postman Environment (missing "values" array).');
  }

  // Parse .env text
  const variables: ParsedEnvImportVariable[] = [];
  const lines = trimmed.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const withoutExport = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIdx = withoutExport.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = withoutExport.slice(0, eqIdx).trim();
    if (!key) continue;
    let val = withoutExport.slice(eqIdx + 1).trim();

    if (val.startsWith('"')) {
      let endIdx = -1;
      for (let i = 1; i < val.length; i += 1) {
        if (val[i] === '\\') {
          i += 1;
          continue;
        }
        if (val[i] === '"') {
          endIdx = i;
          break;
        }
      }
      if (endIdx > 0) {
        const inner = val.slice(1, endIdx);
        val = inner.replace(/\\([nrt"\\])/g, (_, ch: string) => {
          if (ch === 'n') return '\n';
          if (ch === 'r') return '\r';
          if (ch === 't') return '\t';
          return ch;
        });
      }
    } else if (val.startsWith("'")) {
      const endIdx = val.indexOf("'", 1);
      if (endIdx > 0) {
        val = val.slice(1, endIdx);
      }
    } else {
      const commentIdx = val.indexOf(' #');
      if (commentIdx >= 0) {
        val = val.slice(0, commentIdx).trim();
      }
    }

    const isRedactedSentinel = val.trim() === REDACTED_VALUE;
    const isTemplateRef = /^\{\{[^}]+\}\}$/.test(val.trim());
    const secret = isRedactedSentinel || (isSensitiveEnvKey(key) && !isTemplateRef);
    variables.push({
      key,
      value: isRedactedSentinel ? '' : val,
      enabled: true,
      secret,
    });
  }

  if (variables.length === 0) {
    throw new Error('No valid KEY=VALUE entries found in .env content.');
  }

  return {
    format: 'dotenv',
    variables,
  };
}

/* ── Pre-Merge Spec Diff Preview (Secret-Safe) ── */

export interface EndpointFieldDiff {
  field: 'name' | 'method' | 'url' | 'headers' | 'params' | 'body' | 'auth' | 'docMeta';
  before?: string;
  after?: string;
}

export interface EndpointMergeDiffItem {
  key: string;
  incomingId: string;
  status: 'added' | 'updated' | 'unchanged';
  method: HttpMethod;
  name: string;
  url: string;
  changes: EndpointFieldDiff[];
}

export interface CollectionMergeDiffSummary {
  collectionName: string;
  existingCollectionId: string | null;
  existingCollectionName: string | null;
  added: number;
  updated: number;
  unchanged: number;
  preservedManual: number;
  items: EndpointMergeDiffItem[];
}

function summarizeKeyNames(rows: readonly { key: string; enabled: boolean }[]): string {
  const keys = rows
    .filter((r) => r.enabled && r.key.trim().length > 0)
    .map((r) => r.key.trim().toLowerCase())
    .sort();
  return keys.join(', ');
}

function summarizeDocMeta(ep: ApiEndpoint): string {
  const dm = ep.docMeta;
  return JSON.stringify({
    description: ep.description ?? '',
    deprecated: Boolean(dm?.deprecated),
    tags: dm?.tags ?? [],
    params: dm?.parameters?.length ?? 0,
    responses: dm?.responses?.length ?? 0,
  });
}

function computeEndpointFieldDiffs(prev: ApiEndpoint, incoming: ApiEndpoint): EndpointFieldDiff[] {
  const changes: EndpointFieldDiff[] = [];
  if (prev.name !== incoming.name) {
    changes.push({ field: 'name', before: prev.name, after: incoming.name });
  }
  if (prev.method !== incoming.method) {
    changes.push({ field: 'method', before: prev.method, after: incoming.method });
  }
  const prevUrl = redactUrl(prev.url);
  const nextUrl = redactUrl(incoming.url);
  if (prevUrl !== nextUrl) {
    changes.push({ field: 'url', before: prevUrl, after: nextUrl });
  }
  const prevHeaders = summarizeKeyNames(prev.headers);
  const nextHeaders = summarizeKeyNames(incoming.headers);
  if (prevHeaders !== nextHeaders) {
    changes.push({
      field: 'headers',
      before: prevHeaders || '(none)',
      after: nextHeaders || '(none)',
    });
  }
  const prevParams = summarizeKeyNames(prev.params);
  const nextParams = summarizeKeyNames(incoming.params);
  if (prevParams !== nextParams) {
    changes.push({
      field: 'params',
      before: prevParams || '(none)',
      after: nextParams || '(none)',
    });
  }
  const bodyChanged =
    prev.body.mode !== incoming.body.mode ||
    (prev.body.content ?? '') !== (incoming.body.content ?? '') ||
    summarizeKeyNames(prev.body.formRows ?? []) !== summarizeKeyNames(incoming.body.formRows ?? []);
  if (bodyChanged) {
    changes.push({
      field: 'body',
      before: prev.body.mode,
      after: incoming.body.mode,
    });
  }
  // Only compare auth type (never expose token/password literals in diff)
  const effectiveNextAuth = prev.auth.type !== 'none' ? prev.auth.type : incoming.auth.type;
  if (prev.auth.type !== effectiveNextAuth) {
    changes.push({
      field: 'auth',
      before: prev.auth.type,
      after: effectiveNextAuth,
    });
  }
  if (summarizeDocMeta(prev) !== summarizeDocMeta(incoming)) {
    changes.push({ field: 'docMeta' });
  }
  return changes;
}

export function computeCollectionMergeDiff(
  existingCollections: readonly ApiCollection[],
  incoming: ApiCollection,
): CollectionMergeDiffSummary {
  const match = existingCollections.find(
    (c) =>
      c.id === incoming.id ||
      (incoming.source?.externalId &&
        c.source?.externalId &&
        c.source.externalId === incoming.source.externalId &&
        c.source.kind === incoming.source.kind),
  );

  const incomingKeyed = assignUniqueEndpointMergeKeys(incoming.endpoints);
  if (!match) {
    const items: EndpointMergeDiffItem[] = incomingKeyed.map(({ endpoint: ep, key }) => ({
      key,
      incomingId: ep.id,
      status: 'added',
      method: ep.method,
      name: ep.name,
      url: redactUrl(ep.url),
      changes: [],
    }));
    return {
      collectionName: incoming.name,
      existingCollectionId: null,
      existingCollectionName: null,
      added: items.length,
      updated: 0,
      unchanged: 0,
      preservedManual: 0,
      items,
    };
  }

  const existingKeyed = assignUniqueEndpointMergeKeys(match.endpoints);
  const existingByKey = new Map<string, ApiEndpoint>();
  for (const { endpoint: ep, key } of existingKeyed) {
    existingByKey.set(key, ep);
  }

  const seenKeys = new Set<string>();
  const items: EndpointMergeDiffItem[] = [];
  let added = 0;
  let updated = 0;
  let unchanged = 0;

  for (const { endpoint: ep, key } of incomingKeyed) {
    seenKeys.add(key);
    const prev = existingByKey.get(key);
    if (!prev) {
      added += 1;
      items.push({
        key,
        incomingId: ep.id,
        status: 'added',
        method: ep.method,
        name: ep.name,
        url: redactUrl(ep.url),
        changes: [],
      });
    } else {
      const changes = computeEndpointFieldDiffs(prev, ep);
      if (changes.length > 0) {
        updated += 1;
        items.push({
          key,
          incomingId: ep.id,
          status: 'updated',
          method: ep.method,
          name: ep.name,
          url: redactUrl(ep.url),
          changes,
        });
      } else {
        unchanged += 1;
        items.push({
          key,
          incomingId: ep.id,
          status: 'unchanged',
          method: ep.method,
          name: ep.name,
          url: redactUrl(ep.url),
          changes: [],
        });
      }
    }
  }

  let preservedManual = 0;
  for (const { endpoint: prev, key } of existingKeyed) {
    if (!seenKeys.has(key) && prev.source?.kind === 'manual') {
      preservedManual += 1;
    }
  }

  return {
    collectionName: incoming.name,
    existingCollectionId: match.id,
    existingCollectionName: match.name,
    added,
    updated,
    unchanged,
    preservedManual,
    items,
  };
}

export function filterIncomingCollectionByKeys(
  incoming: ApiCollection,
  selectedKeys: ReadonlySet<string> | readonly string[],
): ApiCollection {
  const keySet = selectedKeys instanceof Set ? selectedKeys : new Set(selectedKeys);
  const keptEndpoints = assignUniqueEndpointMergeKeys(incoming.endpoints)
    .filter(({ key }) => keySet.has(key))
    .map(({ endpoint }) => endpoint);
  const folderById = new Map(incoming.folders.map((f) => [f.id, f]));
  const keptFolderIds = new Set<string>();
  for (const ep of keptEndpoints) {
    let cur = ep.folderId ?? null;
    const guard = new Set<string>();
    while (cur && !guard.has(cur)) {
      guard.add(cur);
      keptFolderIds.add(cur);
      cur = folderById.get(cur)?.parentId ?? null;
    }
  }
  const keptFolders = incoming.folders.filter((f) => keptFolderIds.has(f.id));
  return {
    ...incoming,
    folders: keptFolders,
    endpoints: keptEndpoints,
  };
}
