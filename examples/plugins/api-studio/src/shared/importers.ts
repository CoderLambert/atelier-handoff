/**
 * @file 提供 cURL 解析器、OpenAPI 3.0 / Swagger 2.0（JSON/YAML）导入器、Postman v2.1 导入器与幂等集合合并引擎。
 * @implementation 支持多行 cURL（-X/-H/-d/--data/--data-raw/-u/--compressed）、YAML/JSON 双格式 OpenAPI/Swagger 解析（含 requestSchema/responseSchema 提取）、Postman 递归目录导入，并按 source 元数据幂等合并集合同时保留用户自定义断言与提取规则。
 * @updated 2026-12-18T12:25:00-08:00
 */
import { parse as parseYaml } from 'yaml';
import { generateExampleFromSchema, resolveSchemaRef } from './schema-engine.js';
import {
  HTTP_METHODS,
  createEmptyEndpoint,
  type ApiCollection,
  type ApiEndpoint,
  type ApiFolder,
  type AuthConfig,
  type BodyConfig,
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

function extractOpenApiBaseUrl(doc: Record<string, unknown>): string {
  // OpenAPI 3.x servers
  if (Array.isArray(doc.servers) && doc.servers.length > 0) {
    const first = doc.servers[0];
    if (first && typeof first === 'object' && typeof (first as Record<string, unknown>).url === 'string') {
      const serverUrl = ((first as Record<string, unknown>).url as string).trim();
      if (serverUrl && serverUrl !== '/') {
        return serverUrl.replace(/\/+$/u, '');
      }
    }
  }
  // Swagger 2.0 host + basePath
  if (typeof doc.host === 'string' && doc.host.trim()) {
    const schemes = Array.isArray(doc.schemes) ? doc.schemes : ['https'];
    const scheme = typeof schemes[0] === 'string' ? schemes[0] : 'https';
    const basePath = typeof doc.basePath === 'string' ? doc.basePath : '';
    return `${scheme}://${doc.host.trim()}${basePath}`.replace(/\/+$/u, '');
  }
  return '{{baseUrl}}';
}


function dereferenceSchema(
  raw: unknown,
  doc: Record<string, unknown>,
  seenRefs = new Set<string>(),
  depth = 0,
): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  if (depth > 8) return raw as Record<string, unknown>;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.$ref === 'string') {
    if (seenRefs.has(obj.$ref)) {
      return { type: 'object' };
    }
    const resolved = resolveSchemaRef(obj, doc);
    if (!resolved) return undefined;
    const nextSeen = new Set(seenRefs);
    nextSeen.add(obj.$ref);
    return dereferenceSchema(resolved, doc, nextSeen, depth + 1);
  }
  const out: Record<string, unknown> = { ...obj };
  if (obj.properties && typeof obj.properties === 'object' && !Array.isArray(obj.properties)) {
    const nextProps: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj.properties as Record<string, unknown>)) {
      nextProps[k] = dereferenceSchema(v, doc, seenRefs, depth + 1) ?? v;
    }
    out.properties = nextProps;
  }
  if (obj.items && typeof obj.items === 'object') {
    out.items = dereferenceSchema(obj.items, doc, seenRefs, depth + 1) ?? obj.items;
  }
  if (obj.additionalProperties && typeof obj.additionalProperties === 'object') {
    out.additionalProperties =
      dereferenceSchema(obj.additionalProperties, doc, seenRefs, depth + 1) ?? obj.additionalProperties;
  }
  for (const key of ['allOf', 'oneOf', 'anyOf'] as const) {
    if (Array.isArray(obj[key])) {
      out[key] = (obj[key] as unknown[]).map((item) => dereferenceSchema(item, doc, seenRefs, depth + 1) ?? item);
    }
  }
  return out;
}

function extractResponseSchema(
  operation: Record<string, unknown>,
  doc: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const responses = operation.responses;
  if (!responses || typeof responses !== 'object') return undefined;
  const respMap = responses as Record<string, unknown>;
  const successKey =
    Object.keys(respMap).find((k) => k === '200') ??
    Object.keys(respMap).find((k) => k === '201') ??
    Object.keys(respMap).find((k) => /^2\d\d$/u.test(k)) ??
    Object.keys(respMap).find((k) => k === 'default');
  if (!successKey) return undefined;

  const rawResp = resolveSchemaRef(respMap[successKey], doc) ?? (respMap[successKey] as Record<string, unknown>);
  if (!rawResp || typeof rawResp !== 'object') return undefined;

  // OpenAPI 3.x: responses.200.content['application/json'].schema
  const content = rawResp.content;
  if (content && typeof content === 'object') {
    const contentMap = content as Record<string, unknown>;
    const jsonMedia =
      contentMap['application/json'] ??
      Object.entries(contentMap).find(([k]) => k.includes('json'))?.[1] ??
      Object.values(contentMap)[0];
    if (jsonMedia && typeof jsonMedia === 'object') {
      const schema = dereferenceSchema((jsonMedia as Record<string, unknown>).schema, doc);
      if (schema) return schema;
    }
  }

  // Swagger 2.0: responses.200.schema
  if (rawResp.schema) {
    const schema = dereferenceSchema(rawResp.schema, doc);
    if (schema) return schema;
  }

  return undefined;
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
  const description = typeof info.description === 'string' ? info.description.trim() : undefined;
  const baseUrl = extractOpenApiBaseUrl(doc);
  const now = new Date().toISOString();

  const folderMap = new Map<string, ApiFolder>();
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

      const opParams = [
        ...pathLevelParams,
        ...(Array.isArray(operation.parameters) ? operation.parameters : []),
      ];
      const queryParams: KeyValueRow[] = [];
      const headers: KeyValueRow[] = [];
      let requestSchema: Record<string, unknown> | undefined;
      let body: BodyConfig = { mode: 'none', content: '' };

      for (const rawParam of opParams) {
        const param = resolveSchemaRef(rawParam, doc) ?? (rawParam as Record<string, unknown>);
        if (!param || typeof param !== 'object') continue;
        const pIn = String(param.in ?? '').toLowerCase();
        const pName = typeof param.name === 'string' ? param.name : '';
        const pDesc = typeof param.description === 'string' ? param.description : undefined;
        const pRequired = Boolean(param.required);

        if (pIn === 'query' && pName) {
          const pSchema = resolveSchemaRef(param.schema, doc);
          const exampleVal =
            param.example !== undefined
              ? String(param.example)
              : pSchema?.default !== undefined
                ? String(pSchema.default)
                : pSchema?.example !== undefined
                  ? String(pSchema.example)
                  : '';
          queryParams.push(kvRow(pName, exampleVal, pRequired || Boolean(exampleVal), pDesc, pRequired));
        } else if (pIn === 'header' && pName) {
          const exampleVal = param.example !== undefined ? String(param.example) : '';
          headers.push(kvRow(pName, exampleVal, pRequired || Boolean(exampleVal), pDesc));
        } else if (pIn === 'body' && param.schema) {
          // Swagger 2.0 body parameter
          const resolvedBodySchema = dereferenceSchema(param.schema, doc);
          if (resolvedBodySchema) {
            requestSchema = resolvedBodySchema;
            const example = generateExampleFromSchema(resolvedBodySchema, doc);
            body = { mode: 'json', content: JSON.stringify(example, null, 2) };
          }
        }
      }

      // OpenAPI 3.x requestBody
      if (operation.requestBody) {
        const reqBody =
          resolveSchemaRef(operation.requestBody, doc) ??
          (operation.requestBody as Record<string, unknown>);
        const content = reqBody?.content;
        if (content && typeof content === 'object') {
          const contentMap = content as Record<string, unknown>;
          const jsonEntry =
            contentMap['application/json'] ??
            Object.entries(contentMap).find(([k]) => k.includes('json'))?.[1];
          const formEntry = contentMap['application/x-www-form-urlencoded'];
          if (jsonEntry && typeof jsonEntry === 'object') {
            const media = jsonEntry as Record<string, unknown>;
            const resolvedSchema = dereferenceSchema(media.schema, doc);
            if (resolvedSchema) {
              requestSchema = resolvedSchema;
            }
            const example =
              media.example !== undefined
                ? media.example
                : resolvedSchema
                  ? generateExampleFromSchema(resolvedSchema, doc)
                  : {};
            body = { mode: 'json', content: JSON.stringify(example, null, 2) };
          } else if (formEntry && typeof formEntry === 'object') {
            const media = formEntry as Record<string, unknown>;
            const resolvedSchema = resolveSchemaRef(media.schema, doc);
            const props =
              resolvedSchema?.properties && typeof resolvedSchema.properties === 'object'
                ? (resolvedSchema.properties as Record<string, unknown>)
                : {};
            body = {
              mode: 'form-urlencoded',
              content: '',
              formRows: Object.keys(props).map((k) => kvRow(k, '')),
            };
          }
        }
      }

      const responseSchema = extractResponseSchema(operation, doc);
      const operationId = typeof operation.operationId === 'string' ? operation.operationId : undefined;
      const summary =
        (typeof operation.summary === 'string' && operation.summary.trim()) ||
        operationId ||
        `${upper} ${pathKey}`;
      const normalizedPath = pathKey.startsWith('/') ? pathKey : `/${pathKey}`;
      const externalId = operationId ? `op:${operationId}` : `${upper}:${normalizedPath}`;

      endpoints.push(
        createEmptyEndpoint({
          id: makeId('ep', `${origin}:${externalId}`),
          name: summary,
          folderId,
          method: upper as HttpMethod,
          url: `${baseUrl}${normalizedPath}`,
          description: typeof operation.description === 'string' ? operation.description : undefined,
          params: queryParams,
          headers,
          body,
          requestSchema,
          responseSchema,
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
    id: makeId('col', `${sourceKind}:${origin}:${title}`),
    name: title,
    description,
    folders: [...folderMap.values()],
    endpoints,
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
      const params: KeyValueRow[] = [];
      if (typeof req.url === 'string') {
        url = req.url;
      } else if (req.url && typeof req.url === 'object') {
        const urlObj = req.url as Record<string, unknown>;
        url = typeof urlObj.raw === 'string' ? urlObj.raw : '';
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

export function mergeImportedCollection(
  existingCollections: readonly ApiCollection[],
  incoming: ApiCollection,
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
    const key = ep.source?.externalId ?? `${ep.method}:${ep.url}`;
    existingByExternal.set(key, ep);
  }

  let added = 0;
  let updated = 0;
  const mergedEndpoints: ApiEndpoint[] = [];
  const seenKeys = new Set<string>();

  for (const incEp of incoming.endpoints) {
    const key = incEp.source?.externalId ?? `${incEp.method}:${incEp.url}`;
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
        auth: incEp.auth.type === 'none' && prev.auth.type !== 'none' ? prev.auth : incEp.auth,
      });
    }
  }

  // Keep any manually added endpoints inside the synced collection
  for (const prev of current.endpoints) {
    const key = prev.source?.externalId ?? `${prev.method}:${prev.url}`;
    if (!seenKeys.has(key) && prev.source?.kind === 'manual') {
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

  const mergedCollection: ApiCollection = {
    ...current,
    name: incoming.name,
    description: incoming.description ?? current.description,
    folders: [...folderMap.values()],
    endpoints: mergedEndpoints,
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
