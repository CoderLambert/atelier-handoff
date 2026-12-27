/**
 * @file 提供接口文档视图（DocView）的纯函数数据投影：状态码色系、参数/认证回退提取与 Schema 顶层字段解析。
 * @implementation 隔离无副作用的 OpenAPI docMeta 规范化与示例 JSON 格式化逻辑。
 * @updated 2026-12-26T20:05:00-08:00
 */
import { extractRefSchemaName } from '../../../shared/data-models.js';
import { isSensitiveHeaderName, isSensitiveQueryKey } from '../../../shared/redaction.js';
import { resolveSchemaRef } from '../../../shared/schema-engine.js';
import type {
  ApiEndpoint,
  EndpointParameterDoc,
  EndpointSecurityDoc,
} from '../../../shared/types.js';

export interface SchemaFieldSummary {
  name: string;
  type: string;
  required: boolean;
  description?: string;
  example?: string;
  refName?: string;
}

export function statusTone(code: string): '2xx' | '3xx' | '4xx' | '5xx' | 'other' {
  if (/^2\d\d$/u.test(code)) return '2xx';
  if (/^3\d\d$/u.test(code)) return '3xx';
  if (/^4\d\d$/u.test(code)) return '4xx';
  if (/^5\d\d$/u.test(code)) return '5xx';
  return 'other';
}

export function buildFallbackParams(ep: ApiEndpoint): EndpointParameterDoc[] {
  const out: EndpointParameterDoc[] = [];
  for (const row of ep.params) {
    if (!row.enabled || !row.key.trim()) continue;
    out.push({
      name: row.key.trim(),
      in: 'query',
      required: Boolean(row.required),
      type: 'string',
      description: row.description,
      example: isSensitiveQueryKey(row.key) ? undefined : row.value || undefined,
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
      example: isSensitiveHeaderName(row.key) ? undefined : row.value || undefined,
    });
  }
  return out;
}

export function buildFallbackSecurity(ep: ApiEndpoint): EndpointSecurityDoc[] {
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
      {
        name: 'ApiKeyAuth',
        type: 'apiKey',
        in: ep.auth.in,
        paramName: ep.auth.key || 'X-API-Key',
      },
    ];
  }
  return [];
}

interface FlatSchemaField {
  name: string;
  typeLabel: string;
  required: boolean;
  refName?: string;
  description?: string;
}

export function extractTopLevelFields(
  schema: Record<string, unknown> | undefined,
  rootDoc?: Record<string, unknown>,
): FlatSchemaField[] {
  if (!schema || typeof schema !== 'object') return [];
  const resolvedRoot = resolveSchemaRef(schema, rootDoc) ?? schema;
  const rawTarget =
    resolvedRoot.type === 'array' && resolvedRoot.items && typeof resolvedRoot.items === 'object'
      ? (resolvedRoot.items as Record<string, unknown>)
      : resolvedRoot;
  const target = resolveSchemaRef(rawTarget, rootDoc) ?? rawTarget;
  const mergedProps: Record<string, unknown> = {};
  const reqSet = new Set<string>();
  const collectFrom = (rawNode: Record<string, unknown>, depth = 0) => {
    if (depth > 6) return;
    const node = resolveSchemaRef(rawNode, rootDoc) ?? rawNode;
    if (Array.isArray(node.required)) {
      for (const x of node.required) {
        if (typeof x === 'string') reqSet.add(x);
      }
    }
    if (node.properties && typeof node.properties === 'object' && !Array.isArray(node.properties)) {
      for (const [k, v] of Object.entries(node.properties as Record<string, unknown>)) {
        Object.defineProperty(mergedProps, k, {
          value: v,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
    if (Array.isArray(node.allOf)) {
      for (const sub of node.allOf) {
        if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
          collectFrom(sub as Record<string, unknown>, depth + 1);
        }
      }
    }
  };
  collectFrom(target);
  const propEntries = Object.entries(mergedProps);
  if (propEntries.length === 0) return [];
  const out: FlatSchemaField[] = [];
  for (const [name, rawProp] of propEntries) {
    const rawObj =
      rawProp && typeof rawProp === 'object' ? (rawProp as Record<string, unknown>) : {};
    const refName =
      typeof rawObj.$ref === 'string'
        ? (extractRefSchemaName(rawObj.$ref) ?? undefined)
        : rawObj.type === 'array' &&
            rawObj.items &&
            typeof rawObj.items === 'object' &&
            typeof (rawObj.items as Record<string, unknown>).$ref === 'string'
          ? (extractRefSchemaName((rawObj.items as Record<string, unknown>).$ref) ?? undefined)
          : undefined;
    const p = resolveSchemaRef(rawObj, rootDoc) ?? rawObj;
    const rawType =
      refName && typeof rawObj.$ref === 'string'
        ? refName
        : refName && rawObj.type === 'array'
          ? `array<${refName}>`
          : Array.isArray(p.type)
            ? p.type.filter((x) => x !== 'null').join(' | ') || 'any'
            : typeof p.type === 'string'
              ? p.type
              : p.properties
                ? 'object'
                : p.items
                  ? 'array'
                  : 'any';
    const fmt = typeof p.format === 'string' && p.format ? ` <${p.format}>` : '';
    const desc =
      typeof rawObj.description === 'string' && rawObj.description.trim()
        ? rawObj.description.trim()
        : typeof p.description === 'string' && p.description.trim()
          ? p.description.trim()
          : undefined;
    out.push({
      name,
      typeLabel: `${rawType}${fmt}`,
      required: reqSet.has(name),
      ...(refName ? { refName } : {}),
      description: desc,
    });
  }
  return out;
}

export function formatExampleJson(example: unknown): string {
  if (typeof example === 'string') return example;
  try {
    return JSON.stringify(example, null, 2);
  } catch {
    return String(example);
  }
}
