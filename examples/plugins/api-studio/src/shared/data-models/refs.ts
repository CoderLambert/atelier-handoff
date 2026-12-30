/**
 * @file 提供 API Studio 数据模型 `$ref` 指针编解码、引用追踪与递归解引用工具。
 * @implementation 支持 `#/components/schemas/<Name>` 与 Swagger 2.0 `#/definitions/<Name>` 的 RFC 6901 编解码、防环引用递归追踪与重命名级联改写、一键解除关联及深度展开。
 * @updated 2026-12-29T23:25:00-08:00
 */
import { resolveSchemaRef } from '../schema-engine.js';
import type { ApiDataModel, ApiEndpoint, SchemaUsageRef } from '../types.js';

export const SCHEMA_REF_PREFIX = '#/components/schemas/';
export const SWAGGER_DEF_REF_PREFIX = '#/definitions/';

const MAX_TRAVERSAL_DEPTH = 24;

function escapeJsonPointerSegment(seg: string): string {
  return seg.replace(/~/gu, '~0').replace(/\//gu, '~1');
}

function unescapeJsonPointerSegment(seg: string): string {
  return seg.replace(/~1/gu, '/').replace(/~0/gu, '~');
}

/** Build a canonical OpenAPI 3.x `$ref` pointer for a named data model. */
export function makeSchemaRef(name: string): string {
  return `${SCHEMA_REF_PREFIX}${escapeJsonPointerSegment(name)}`;
}

/** Extract the model name from `#/components/schemas/<Name>` or `#/definitions/<Name>`. */
export function extractRefSchemaName(ref: unknown): string | null {
  if (typeof ref !== 'string') return null;
  if (ref.startsWith(SCHEMA_REF_PREFIX)) {
    const rest = ref.slice(SCHEMA_REF_PREFIX.length);
    if (!rest || rest.includes('/')) return null;
    return unescapeJsonPointerSegment(rest);
  }
  if (ref.startsWith(SWAGGER_DEF_REF_PREFIX)) {
    const rest = ref.slice(SWAGGER_DEF_REF_PREFIX.length);
    if (!rest || rest.includes('/')) return null;
    return unescapeJsonPointerSegment(rest);
  }
  return null;
}

/** Normalize Swagger 2.0 `#/definitions/X` to `#/components/schemas/X`. */
export function normalizeComponentRef(ref: string): string {
  const name = extractRefSchemaName(ref);
  return name ? makeSchemaRef(name) : ref;
}

/** Build a prototype-safe `{ components: { schemas } }` root document for `schema-engine.ts`. */
export function buildSchemaRootDoc(
  schemas:
    | Readonly<Record<string, Record<string, unknown>>>
    | readonly ApiDataModel[]
    | null
    | undefined,
): Record<string, unknown> | undefined {
  if (!schemas) return undefined;
  const map = Object.create(null) as Record<string, Record<string, unknown>>;
  let count = 0;
  if (Array.isArray(schemas)) {
    for (const item of schemas) {
      if (!item || typeof item.name !== 'string' || !item.name.trim()) continue;
      if (item.schema && typeof item.schema === 'object' && !Array.isArray(item.schema)) {
        Object.defineProperty(map, item.name, {
          value: item.schema,
          enumerable: true,
          writable: true,
          configurable: true,
        });
        count += 1;
      }
    }
  } else {
    for (const [name, schema] of Object.entries(schemas)) {
      if (!name.trim() || !schema || typeof schema !== 'object' || Array.isArray(schema)) continue;
      Object.defineProperty(map, name, {
        value: schema,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      count += 1;
    }
  }
  if (count === 0) return undefined;
  return { components: { schemas: map } };
}

/** Infer a concise display root type badge for a schema (`object`, `array`, `enum`, `$ref`, `allOf`, etc.). */
export function inferSchemaRootType(schema: unknown): string {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return 'any';
  const obj = schema as Record<string, unknown>;
  if (typeof obj.$ref === 'string') return '$ref';
  if (Array.isArray(obj.allOf) && obj.allOf.length > 0) return 'allOf';
  if (Array.isArray(obj.oneOf) && obj.oneOf.length > 0) return 'oneOf';
  if (Array.isArray(obj.anyOf) && obj.anyOf.length > 0) return 'anyOf';
  if (Array.isArray(obj.enum) && obj.enum.length > 0) return 'enum';
  if (typeof obj.type === 'string' && obj.type) return obj.type;
  if (Array.isArray(obj.type) && obj.type.length > 0) {
    const nonNull = obj.type.find((t) => typeof t === 'string' && t !== 'null');
    return typeof nonNull === 'string' ? nonNull : String(obj.type[0]);
  }
  if (obj.properties && typeof obj.properties === 'object') return 'object';
  if (obj.items) return 'array';
  return 'any';
}

/** Recursively collect all referenced data model names inside a schema or endpoint payload. */
export function collectSchemaRefs(node: unknown, out = new Set<string>(), depth = 0): Set<string> {
  if (depth > MAX_TRAVERSAL_DEPTH || !node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectSchemaRefs(item, out, depth + 1);
    }
    return out;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.$ref === 'string') {
    const name = extractRefSchemaName(obj.$ref);
    if (name) out.add(name);
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      collectSchemaRefs(val, out, depth + 1);
    }
  }
  return out;
}

/** Collect all schema names referenced by an ApiEndpoint (requestSchema, responseSchema, docMeta). */
export function collectEndpointSchemaRefs(endpoint: ApiEndpoint): Set<string> {
  const refs = new Set<string>();
  collectSchemaRefs(endpoint.requestSchema, refs);
  collectSchemaRefs(endpoint.responseSchema, refs);
  if (endpoint.docMeta?.responses) {
    for (const resp of endpoint.docMeta.responses) {
      if (resp.schema) collectSchemaRefs(resp.schema, refs);
    }
  }
  return refs;
}

/** Compute where-used references for a named data model across endpoints and other models. */
export function findSchemaUsages(
  targetName: string,
  endpoints: readonly ApiEndpoint[],
  models: readonly ApiDataModel[],
): SchemaUsageRef[] {
  const usages: SchemaUsageRef[] = [];
  for (const ep of endpoints) {
    const locations: string[] = [];
    if (collectSchemaRefs(ep.requestSchema).has(targetName)) {
      locations.push('Request Body');
    }
    if (collectSchemaRefs(ep.responseSchema).has(targetName)) {
      locations.push('Response');
    } else if (ep.docMeta?.responses?.some((r) => collectSchemaRefs(r.schema).has(targetName))) {
      locations.push('Response');
    }

    if (locations.length > 0) {
      usages.push({
        kind: 'endpoint',
        id: ep.id,
        name: ep.name,
        method: ep.method,
        location: locations.join(', '),
      });
    }
  }
  for (const model of models) {
    if (model.name === targetName) continue;
    if (collectSchemaRefs(model.schema).has(targetName)) {
      usages.push({
        kind: 'schema',
        id: model.id,
        name: model.name,
        location: 'Nested $ref',
      });
    }
  }
  return usages;
}

/** Immutably rewrite all `$ref` pointers referencing `oldName` to `newName` (prototype-safe). */
export function rewriteSchemaRefs<T>(
  node: T,
  oldName: string,
  newName: string,
  depth = 0,
  visited = new WeakSet<object>(),
): { value: T; changed: boolean } {
  if (depth > MAX_TRAVERSAL_DEPTH || !node || typeof node !== 'object' || oldName === newName) {
    return { value: node, changed: false };
  }
  if (visited.has(node as object)) {
    return { value: node, changed: false };
  }
  visited.add(node as object);
  if (Array.isArray(node)) {
    let changed = false;
    const next = node.map((item) => {
      const res = rewriteSchemaRefs(item, oldName, newName, depth + 1);
      if (res.changed) changed = true;
      return res.value;
    });
    return { value: (changed ? next : node) as T, changed };
  }
  const obj = node as Record<string, unknown>;
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === '$ref' && typeof v === 'string' && extractRefSchemaName(v) === oldName) {
      changed = true;
      Object.defineProperty(next, k, {
        value: makeSchemaRef(newName),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else if (v && typeof v === 'object') {
      const res = rewriteSchemaRefs(v, oldName, newName, depth + 1);
      if (res.changed) changed = true;
      Object.defineProperty(next, k, {
        value: res.value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else {
      Object.defineProperty(next, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return { value: (changed ? next : node) as T, changed };
}

/**
 * Unlink (`解除关联`) a single `$ref` schema node by dereferencing its top-level target
 * into an independent deep-cloned copy (preserving sibling description/nullable/example).
 */
export function dereferenceSchemaOnce(
  schema: Record<string, unknown>,
  rootDoc?: Record<string, unknown>,
): Record<string, unknown> {
  if (typeof schema.$ref !== 'string' || !rootDoc) return structuredClone(schema);
  const resolved = resolveSchemaRef(schema, rootDoc);
  if (!resolved) {
    const copy = structuredClone(schema);
    delete copy.$ref;
    return copy;
  }
  return structuredClone(resolved);
}

/** Deeply expand `$ref` nodes up to `maxDepth` with cycle protection (useful for MCP / codegen). */
export function resolveSchemaDeep(
  rawSchema: unknown,
  rootDoc?: Record<string, unknown>,
  maxDepth = 6,
  seenRefs = new Set<string>(),
): Record<string, unknown> {
  if (!rawSchema || typeof rawSchema !== 'object' || Array.isArray(rawSchema)) {
    return {};
  }
  const obj = rawSchema as Record<string, unknown>;
  if (typeof obj.$ref === 'string') {
    const refStr = obj.$ref;
    if (seenRefs.has(refStr) || maxDepth <= 0 || !rootDoc) {
      return structuredClone(obj);
    }
    const resolved = resolveSchemaRef(obj, rootDoc);
    if (!resolved) return structuredClone(obj);
    const nextSeen = new Set(seenRefs);
    nextSeen.add(refStr);
    return resolveSchemaDeep(resolved, rootDoc, maxDepth - 1, nextSeen);
  }
  if (maxDepth <= 0) return structuredClone(obj);

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'properties' && v && typeof v === 'object' && !Array.isArray(v)) {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        Object.defineProperty(props, pk, {
          value: resolveSchemaDeep(pv, rootDoc, maxDepth - 1, seenRefs),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      Object.defineProperty(out, k, {
        value: props,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else if (k === 'items' && v && typeof v === 'object' && !Array.isArray(v)) {
      Object.defineProperty(out, k, {
        value: resolveSchemaDeep(v, rootDoc, maxDepth - 1, seenRefs),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else if ((k === 'allOf' || k === 'oneOf' || k === 'anyOf') && Array.isArray(v)) {
      Object.defineProperty(out, k, {
        value: v.map((branch) => resolveSchemaDeep(branch, rootDoc, maxDepth - 1, seenRefs)),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else {
      Object.defineProperty(out, k, {
        value: v && typeof v === 'object' ? structuredClone(v) : v,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return out;
}
