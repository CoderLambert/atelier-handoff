/**
 * @file 提供 OpenAPI / Swagger Schema 的有界 $ref 展开、示例提取与参数类型格式化。
 * @implementation 保留 knownSchemaNames 中的数据模型引用以防循环膨胀，并在展开外部或内联引用时保留 OpenAPI 3.0/3.1 同级元数据。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { extractRefSchemaName, makeSchemaRef } from '../../data-models.js';
import { resolveSchemaRef } from '../../schema-engine.js';

export function dereferenceSchema(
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

export function extractMediaExample(media: Record<string, unknown>): unknown {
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

export function formatParamType(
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
