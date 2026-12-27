/**
 * @file 提供 OpenAPI 3.x requestBody 与 Swagger 2.0 body 参数解析器。
 * @implementation 支持 JSON、x-www-form-urlencoded、multipart/form-data、application/octet-stream 及回退媒体类型的 Schema 提取与默认请求体示例生成。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { generateExampleFromSchema, resolveSchemaRef } from '../../schema-engine.js';
import type { BodyConfig } from '../../types.js';
import { kvRow } from '../curl.js';
import { dereferenceSchema, extractMediaExample } from './schema-deref.js';

export interface ParsedOpenApiRequestBody {
  body: BodyConfig;
  requestSchema?: Record<string, unknown>;
  requestBodyContentType?: string;
  requestBodyDescription?: string;
  requestBodyRequired?: boolean;
}

export function parseOpenApiRequestBody(
  operation: Record<string, unknown>,
  rawBodyParams: Record<string, unknown>[],
  doc: Record<string, unknown>,
  knownSchemaNames: ReadonlySet<string>,
): ParsedOpenApiRequestBody {
  let requestSchema: Record<string, unknown> | undefined;
  let requestBodyContentType: string | undefined;
  let requestBodyDescription: string | undefined;
  let requestBodyRequired: boolean | undefined;
  let body: BodyConfig = { mode: 'none', content: '' };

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
      const formEntry = entries.find(
        ([k]) => k.toLowerCase() === 'application/x-www-form-urlencoded',
      );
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
            const ps = (propSchema && typeof propSchema === 'object' ? propSchema : {}) as Record<
              string,
              unknown
            >;
            const isFile =
              ps.format === 'binary' || ps.format === 'byte' || ps.contentMediaType !== undefined;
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

  return {
    body,
    requestSchema,
    requestBodyContentType,
    requestBodyDescription,
    requestBodyRequired,
  };
}
