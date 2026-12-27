/**
 * @file 提供 OpenAPI 3.0 / Swagger 2.0 规范导入器与 Schema 展开、安全方案及响应元数据提取。
 * @implementation 支持 servers 变量替换、$ref 有界展开、数据模型提取与示例生成。
 * @updated 2026-12-26T19:35:00-08:00
 */
import { extractRefSchemaName, makeSchemaRef } from '../data-models.js';
import { generateExampleFromSchema, resolveSchemaRef } from '../schema-engine.js';
import {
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
} from '../types.js';
import { kvRow, makeId, METHOD_SET, parseStructuredDocument } from './curl.js';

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
          Object.defineProperty(preserved, k, {
            value: v,
            enumerable: true,
            writable: true,
            configurable: true,
          });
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
    Object.defineProperty(out, k, {
      value: v,
      enumerable: true,
      writable: true,
      configurable: true,
    });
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
    out.items =
      dereferenceSchema(obj.items, doc, seenRefs, depth + 1, knownSchemaNames) ?? obj.items;
  }
  if (obj.additionalProperties && typeof obj.additionalProperties === 'object') {
    out.additionalProperties =
      dereferenceSchema(obj.additionalProperties, doc, seenRefs, depth + 1, knownSchemaNames) ??
      obj.additionalProperties;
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
      if (
        entry &&
        typeof entry === 'object' &&
        (entry as Record<string, unknown>).value !== undefined
      ) {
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
    const rawResp =
      resolveSchemaRef(respMap[statusCode], doc) ??
      (respMap[statusCode] as Record<string, unknown>);
    if (!rawResp || typeof rawResp !== 'object') continue;

    const description =
      typeof rawResp.description === 'string' && rawResp.description.trim()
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

function formatParamType(
  schema: Record<string, unknown> | undefined,
  param: Record<string, unknown>,
): {
  type: string;
  format?: string;
  enumValues?: string[];
  defaultValue?: string;
} {
  const rawType =
    typeof schema?.type === 'string'
      ? schema.type
      : Array.isArray(schema?.type)
        ? (schema.type as unknown[]).filter((t): t is string => typeof t === 'string').join(' | ')
        : typeof param.type === 'string'
          ? param.type
          : 'string';

  let type = rawType;
  if (rawType === 'array') {
    const items =
      schema?.items && typeof schema.items === 'object'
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
  const enumValues =
    rawEnum && rawEnum.length > 0 ? rawEnum.slice(0, 12).map((v) => String(v)) : undefined;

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
    components?.securitySchemes && typeof components.securitySchemes === 'object'
      ? components.securitySchemes
      : doc.securityDefinitions && typeof doc.securityDefinitions === 'object'
        ? doc.securityDefinitions
        : {}
  ) as Record<string, unknown>;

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
        const scheme =
          typeof rawScheme.scheme === 'string' ? rawScheme.scheme.toLowerCase() : 'bearer';
        const bearerFormat =
          typeof rawScheme.bearerFormat === 'string' ? rawScheme.bearerFormat : undefined;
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
        const paramName =
          typeof rawScheme.name === 'string' && rawScheme.name.trim()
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

  const info = (doc.info && typeof doc.info === 'object' ? doc.info : {}) as Record<
    string,
    unknown
  >;
  const title =
    typeof info.title === 'string' && info.title.trim() ? info.title.trim() : 'OpenAPI Collection';
  const version =
    typeof info.version === 'string' && info.version.trim() ? info.version.trim() : undefined;
  const description =
    typeof info.description === 'string' && info.description.trim()
      ? info.description.trim()
      : undefined;
  const servers = extractOpenApiServers(doc);
  const baseUrl = extractOpenApiBaseUrl(doc);
  const now = new Date().toISOString();

  const folderMap = new Map<string, ApiFolder>();
  const collectionId = makeId('col', `${sourceKind}:${origin}:${title}`);
  const rawSchemasSource =
    doc.components &&
    typeof doc.components === 'object' &&
    !Array.isArray(doc.components) &&
    (doc.components as Record<string, unknown>).schemas &&
    typeof (doc.components as Record<string, unknown>).schemas === 'object' &&
    !Array.isArray((doc.components as Record<string, unknown>).schemas)
      ? ((doc.components as Record<string, unknown>).schemas as Record<string, unknown>)
      : doc.definitions && typeof doc.definitions === 'object' && !Array.isArray(doc.definitions)
        ? (doc.definitions as Record<string, unknown>)
        : null;

  const knownSchemaNames = new Set<string>();
  if (rawSchemasSource) {
    for (const [schemaName, rawSchema] of Object.entries(rawSchemasSource)) {
      if (
        schemaName.trim() &&
        rawSchema &&
        typeof rawSchema === 'object' &&
        !Array.isArray(rawSchema)
      ) {
        knownSchemaNames.add(schemaName);
      }
    }
  }

  const dataModels: ApiDataModel[] = [];
  if (rawSchemasSource) {
    for (const schemaName of knownSchemaNames) {
      const rawSchema = rawSchemasSource[schemaName] as Record<string, unknown>;
      const normalized =
        dereferenceSchema(
          rawSchema,
          doc,
          new Set([makeSchemaRef(schemaName)]),
          0,
          knownSchemaNames,
        ) ?? rawSchema;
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
  const paths = (doc.paths && typeof doc.paths === 'object' ? doc.paths : {}) as Record<
    string,
    unknown
  >;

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
        const pDesc =
          typeof param.description === 'string' && param.description.trim()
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
          queryParams.push(
            kvRow(pName, exampleVal, pRequired || Boolean(exampleVal), pDesc, pRequired),
          );
        } else if (pIn === 'header' && pName) {
          headers.push(
            kvRow(pName, exampleVal, pRequired || Boolean(exampleVal), pDesc, pRequired),
          );
        }
      }

      // Swagger 2.0 body parameter
      for (const param of rawBodyParams) {
        if (!param.schema) continue;
        const resolvedBodySchema = dereferenceSchema(
          param.schema,
          doc,
          new Set(),
          0,
          knownSchemaNames,
        );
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
          const formEntry = entries.find(
            ([k]) => k.toLowerCase() === 'application/x-www-form-urlencoded',
          );
          const multipartEntry = entries.find(([k]) => k.toLowerCase() === 'multipart/form-data');
          const binaryEntry = entries.find(([k]) => k.toLowerCase() === 'application/octet-stream');
          if (jsonEntry && jsonEntry[1] && typeof jsonEntry[1] === 'object') {
            requestBodyContentType = jsonEntry[0];
            const media = jsonEntry[1] as Record<string, unknown>;
            const resolvedSchema = dereferenceSchema(
              media.schema,
              doc,
              new Set(),
              0,
              knownSchemaNames,
            );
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
            const resolvedSchema = dereferenceSchema(
              media.schema,
              doc,
              new Set(),
              0,
              knownSchemaNames,
            );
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
            const resolvedSchema = dereferenceSchema(
              media.schema,
              doc,
              new Set(),
              0,
              knownSchemaNames,
            );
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
                const ps = (
                  propSchema && typeof propSchema === 'object' ? propSchema : {}
                ) as Record<string, unknown>;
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
            const resolvedSchema = dereferenceSchema(
              media.schema,
              doc,
              new Set(),
              0,
              knownSchemaNames,
            );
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
            const resolvedSchema = dereferenceSchema(
              media.schema,
              doc,
              new Set(),
              0,
              knownSchemaNames,
            );
            if (resolvedSchema) {
              requestSchema = resolvedSchema;
            }
          }
        }
      }

      const { responses: responseDocs, primarySchema: responseSchema } = extractResponsesMeta(
        operation,
        doc,
        knownSchemaNames,
      );
      const { securityDocs, inferredAuth } = extractSecurityDocs(operation, doc);
      const operationId =
        typeof operation.operationId === 'string' ? operation.operationId : undefined;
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
          description:
            typeof operation.description === 'string' ? operation.description.trim() : undefined,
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
