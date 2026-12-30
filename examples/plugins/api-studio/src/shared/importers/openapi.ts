/**
 * @file 提供 OpenAPI 3.0 / Swagger 2.0 规范导入器与 Schema 展开、安全方案及响应元数据提取。
 * @implementation 编排 servers 解析、数据模型提取、参数去重与请求体/响应/安全元数据组装。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { makeSchemaRef } from '../data-models.js';
import { resolveSchemaRef } from '../schema-engine.js';
import {
  createEmptyEndpoint,
  type ApiCollection,
  type ApiDataModel,
  type ApiEndpoint,
  type ApiFolder,
  type EndpointDocMeta,
  type EndpointParameterDoc,
  type EndpointParameterLocation,
  type EndpointSourceMeta,
  type HttpMethod,
  type KeyValueRow,
} from '../types.js';
import { kvRow, makeId, METHOD_SET, parseStructuredDocument } from './curl.js';
import {
  extractOpenApiBaseUrl,
  extractOpenApiServers,
  extractResponsesMeta,
  extractSecurityDocs,
} from './openapi/metadata-extractors.js';
import { parseOpenApiRequestBody } from './openapi/request-body.js';
import { dereferenceSchema, formatParamType } from './openapi/schema-deref.js';

export { extractOpenApiServers };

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
      const tagName = tags[0];
      if (tagName !== undefined) {
        let folder = folderMap.get(tagName);
        if (!folder) {
          folder = {
            id: makeId('fld', `${origin}:${tagName}`),
            name: tagName,
            parentId: null,
            source: { kind: sourceKind, origin, externalId: `tag:${tagName}`, syncedAt: now },
          };
          folderMap.set(tagName, folder);
        }
        folderId = folder.id;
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

      const {
        body,
        requestSchema,
        requestBodyContentType,
        requestBodyDescription,
        requestBodyRequired,
      } = parseOpenApiRequestBody(operation, rawBodyParams, doc, knownSchemaNames);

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
