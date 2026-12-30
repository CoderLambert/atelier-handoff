/**
 * @file 提供 OpenAPI / JSON Schema `$ref` 解析与 `allOf` 合并工具。
 * @implementation 支持循环 `$ref` 防护、Swagger 2.0 `definitions` 回退查找及原型安全属性合并。
 * @updated 2026-12-29T23:25:00-08:00
 */

export type JsonSchema = Record<string, unknown>;

export function asSchemaObject(val: unknown): JsonSchema | null {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as JsonSchema) : null;
}

export function resolveSchemaRef(
  schema: unknown,
  rootDoc?: Record<string, unknown>,
  visited = new Set<string>(),
): JsonSchema | null {
  const obj = asSchemaObject(schema);
  if (!obj) return null;

  const ref = obj.$ref;
  if (typeof ref === 'string' && ref.startsWith('#/') && rootDoc) {
    if (visited.has(ref)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(ref);
    const parts = ref
      .slice(2)
      .split('/')
      .map((p) => p.replace(/~1/gu, '/').replace(/~0/gu, '~'));
    let cursor: unknown = rootDoc;
    for (const part of parts) {
      if (
        cursor &&
        typeof cursor === 'object' &&
        !Array.isArray(cursor) &&
        Object.prototype.hasOwnProperty.call(cursor, part)
      ) {
        cursor = (cursor as Record<string, unknown>)[part];
      } else {
        cursor = undefined;
        break;
      }
    }
    const defName = parts.length === 3 ? parts[2] : undefined;
    if (
      cursor === undefined &&
      defName !== undefined &&
      parts[0] === 'components' &&
      parts[1] === 'schemas' &&
      rootDoc.definitions &&
      typeof rootDoc.definitions === 'object' &&
      !Array.isArray(rootDoc.definitions) &&
      Object.prototype.hasOwnProperty.call(rootDoc.definitions, defName)
    ) {
      cursor = (rootDoc.definitions as Record<string, unknown>)[defName];
    }
    const resolved = resolveSchemaRef(cursor, rootDoc, nextVisited);
    if (!resolved) return null;
    const siblingKeys = Object.keys(obj).filter((k) => k !== '$ref');
    if (siblingKeys.length === 0) return resolved;
    const merged: JsonSchema = {};
    for (const [k, v] of Object.entries(resolved)) {
      Object.defineProperty(merged, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    for (const k of siblingKeys) {
      Object.defineProperty(merged, k, {
        value: obj[k],
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return merged;
  }

  return obj;
}

export function mergeAllOf(
  schemas: readonly unknown[],
  rootDoc?: Record<string, unknown>,
  depth = 0,
): JsonSchema {
  const merged: JsonSchema = { type: 'object', properties: {}, required: [] };
  const mergedProps: Record<string, unknown> = {};
  const mergedReq = new Set<string>();

  for (const item of schemas) {
    const resolved = resolveSchemaRef(item, rootDoc);
    if (!resolved) continue;
    if (resolved.properties && typeof resolved.properties === 'object') {
      for (const [k, v] of Object.entries(resolved.properties as Record<string, unknown>)) {
        Object.defineProperty(mergedProps, k, {
          value: v,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
    if (Array.isArray(resolved.required)) {
      for (const req of resolved.required) {
        if (typeof req === 'string') mergedReq.add(req);
      }
    }
    if (Array.isArray(resolved.allOf) && depth < 4) {
      const sub = mergeAllOf(resolved.allOf, rootDoc, depth + 1);
      if (sub.properties && typeof sub.properties === 'object') {
        for (const [k, v] of Object.entries(sub.properties as Record<string, unknown>)) {
          Object.defineProperty(mergedProps, k, {
            value: v,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
      }
      if (Array.isArray(sub.required)) {
        for (const req of sub.required) {
          if (typeof req === 'string') mergedReq.add(req);
        }
      }
    }
  }
  merged.properties = mergedProps;
  merged.required = [...mergedReq];
  return merged;
}
