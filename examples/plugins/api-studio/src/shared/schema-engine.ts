/**
 * @file 提供 OpenAPI / JSON Schema $ref 解析、拟真请求示例生成与响应契约自动校验引擎。
 * @implementation 支持递归深度限制与循环 $ref 防护；支持从 Schema 生成符合 format/enum/example 的拟真 JSON，并对比真实响应体输出缺字段与类型不匹配明细。
 * @updated 2026-12-19T07:22:00-08:00
 */
import type { SchemaValidationResult, SchemaViolation } from './types.js';

type JsonSchema = Record<string, unknown>;

function asSchemaObject(val: unknown): JsonSchema | null {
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
      if (cursor && typeof cursor === 'object' && !Array.isArray(cursor)) {
        cursor = (cursor as Record<string, unknown>)[part];
      } else {
        cursor = undefined;
        break;
      }
    }
    return resolveSchemaRef(cursor, rootDoc, nextVisited);
  }

  return obj;
}

function mergeAllOf(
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
      Object.assign(mergedProps, resolved.properties);
    }
    if (Array.isArray(resolved.required)) {
      for (const req of resolved.required) {
        if (typeof req === 'string') mergedReq.add(req);
      }
    }
    if (Array.isArray(resolved.allOf) && depth < 4) {
      const sub = mergeAllOf(resolved.allOf, rootDoc, depth + 1);
      if (sub.properties && typeof sub.properties === 'object') {
        Object.assign(mergedProps, sub.properties);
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

function sampleStringForFormat(format: string | undefined, fieldHint?: string): string {
  const hint = (fieldHint ?? '').toLowerCase();
  switch (format) {
    case 'email':
      return 'user@example.com';
    case 'uuid':
    case 'guid':
      return '550e8400-e29b-41d4-a716-446655440000';
    case 'date-time':
      return '2026-01-15T09:30:00Z';
    case 'date':
      return '2026-01-15';
    case 'uri':
    case 'url':
      return 'https://api.example.com/resource';
    case 'ipv4':
      return '127.0.0.1';
    default:
      if (hint.includes('email')) return 'user@example.com';
      if (hint.includes('id')) return 'id_1001';
      if (hint.includes('name') || hint.includes('title')) return 'Sample Name';
      if (hint.includes('url') || hint.includes('avatar')) return 'https://example.com/item';
      if (hint.includes('phone')) return '+1-415-555-0100';
      if (hint.includes('token')) return 'sample_token_value';
      return 'string';
  }
}

export function generateExampleFromSchema(
  rawSchema: unknown,
  rootDoc?: Record<string, unknown>,
  depth = 0,
  fieldHint?: string,
): unknown {
  if (depth > 6) return null;
  const schema = resolveSchemaRef(rawSchema, rootDoc);
  if (!schema) return {};

  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];

  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    const merged = mergeAllOf(schema.allOf, rootDoc, depth + 1);
    return generateExampleFromSchema(merged, rootDoc, depth + 1, fieldHint);
  }
  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    return generateExampleFromSchema(schema.oneOf[0], rootDoc, depth + 1, fieldHint);
  }
  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    return generateExampleFromSchema(schema.anyOf[0], rootDoc, depth + 1, fieldHint);
  }

  const rawType = Array.isArray(schema.type)
    ? schema.type.find((t) => t !== 'null') ?? schema.type[0]
    : schema.type;

  const inferredType =
    typeof rawType === 'string'
      ? rawType
      : schema.properties
        ? 'object'
        : schema.items
          ? 'array'
          : 'string';

  switch (inferredType) {
    case 'object': {
      const result: Record<string, unknown> = {};
      const props = asSchemaObject(schema.properties);
      if (props) {
        for (const [key, propSchema] of Object.entries(props)) {
          result[key] = generateExampleFromSchema(propSchema, rootDoc, depth + 1, key);
        }
      }
      return result;
    }
    case 'array': {
      const itemExample = generateExampleFromSchema(schema.items, rootDoc, depth + 1, fieldHint);
      return [itemExample];
    }
    case 'integer': {
      const min = typeof schema.minimum === 'number' ? schema.minimum : 1;
      return Math.ceil(min);
    }
    case 'number': {
      const min = typeof schema.minimum === 'number' ? schema.minimum : 12.5;
      return min;
    }
    case 'boolean':
      return true;
    case 'null':
      return null;
    case 'string':
    default:
      return sampleStringForFormat(
        typeof schema.format === 'string' ? schema.format : undefined,
        fieldHint,
      );
  }
}

function getRuntimeType(val: unknown): string {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  return typeof val;
}

function matchesSchemaType(val: unknown, expectedType: string): boolean {
  const actual = getRuntimeType(val);
  if (expectedType === 'integer') {
    return typeof val === 'number' && Number.isInteger(val);
  }
  if (expectedType === 'number') {
    return typeof val === 'number' && Number.isFinite(val);
  }
  return actual === expectedType;
}

export function validateResponseAgainstSchema(
  data: unknown,
  rawSchema: Record<string, unknown> | undefined,
  rootDoc?: Record<string, unknown>,
): SchemaValidationResult {
  const checkedAt = new Date().toISOString();
  if (!rawSchema) {
    return { checked: false, valid: true, violations: [], checkedAt };
  }

  const violations: SchemaViolation[] = [];
  const MAX_VIOLATIONS = 40;

  function walk(val: unknown, nodeSchema: unknown, path: string, depth: number): void {
    if (violations.length >= MAX_VIOLATIONS || depth > 10) return;
    const schema = resolveSchemaRef(nodeSchema, rootDoc);
    if (!schema) return;

    if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
      const merged = mergeAllOf(schema.allOf, rootDoc, depth + 1);
      walk(val, merged, path, depth + 1);
      return;
    }

    if (val === null && schema.nullable === true) {
      return;
    }

    const expectedTypes: string[] = Array.isArray(schema.type)
      ? schema.type.filter((t): t is string => typeof t === 'string')
      : typeof schema.type === 'string'
        ? [schema.type]
        : schema.properties
          ? ['object']
          : schema.items
            ? ['array']
            : [];

    if (expectedTypes.length > 0) {
      const matched = expectedTypes.some((t) => matchesSchemaType(val, t));
      if (!matched) {
        violations.push({
          path,
          kind: 'type-mismatch',
          expected: expectedTypes.join(' | '),
          actual: getRuntimeType(val),
          message: `Expected ${expectedTypes.join(' | ')}, got ${getRuntimeType(val)}`,
        });
        return;
      }
    }

    if (Array.isArray(schema.enum) && schema.enum.length > 0) {
      const enumHit = schema.enum.some((candidate) => candidate === val);
      if (!enumHit) {
        violations.push({
          path,
          kind: 'enum-mismatch',
          expected: schema.enum.map((v) => JSON.stringify(v)).join(', '),
          actual: JSON.stringify(val),
          message: `Value ${JSON.stringify(val)} is not in enum [${schema.enum.map((v) => JSON.stringify(v)).join(', ')}]`,
        });
      }
    }

    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      const objVal = val as Record<string, unknown>;
      const required = Array.isArray(schema.required)
        ? schema.required.filter((r): r is string => typeof r === 'string')
        : [];
      for (const reqKey of required) {
        if (!Object.prototype.hasOwnProperty.call(objVal, reqKey) || objVal[reqKey] === undefined) {
          violations.push({
            path: `${path}.${reqKey}`,
            kind: 'missing-required',
            expected: 'required field',
            actual: 'missing',
            message: `Missing required field "${reqKey}"`,
          });
        }
      }

      const props = asSchemaObject(schema.properties);
      if (props) {
        for (const [key, propSchema] of Object.entries(props)) {
          if (Object.prototype.hasOwnProperty.call(objVal, key) && objVal[key] !== undefined) {
            walk(objVal[key], propSchema, `${path}.${key}`, depth + 1);
          }
        }
      }
    } else if (Array.isArray(val) && schema.items) {
      const sampleCount = Math.min(val.length, 20);
      for (let i = 0; i < sampleCount; i++) {
        walk(val[i], schema.items, `${path}[${i}]`, depth + 1);
      }
    }
  }

  walk(data, rawSchema, '$', 0);
  return {
    checked: true,
    valid: violations.length === 0,
    violations,
    checkedAt,
  };
}


const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/u;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const URI_RE = /^https?:\/\/[^\s]+$/iu;

function inferStringFormat(val: string): string | undefined {
  if (UUID_RE.test(val)) return 'uuid';
  if (ISO_DATETIME_RE.test(val)) return 'date-time';
  if (ISO_DATE_RE.test(val)) return 'date';
  if (URI_RE.test(val)) return 'uri';
  if (EMAIL_RE.test(val)) return 'email';
  return undefined;
}

/**
 * Infers an OpenAPI 3.0 / JSON Schema object from an arbitrary parsed JSON value.
 * Used by the 1-click "Extract to Response Spec" workflow in ResponseViewer.
 */
export function inferJsonSchemaFromValue(
  value: unknown,
  maxDepth = 6,
  depth = 0,
): Record<string, unknown> {
  if (depth >= maxDepth) {
    return {};
  }
  if (value === null) {
    return { nullable: true };
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return { type: 'array', items: {} };
    }
    const firstNonNull = value.find((item) => item !== null && item !== undefined);
    const itemsSchema =
      firstNonNull !== undefined
        ? inferJsonSchemaFromValue(firstNonNull, maxDepth, depth + 1)
        : { nullable: true };
    return { type: 'array', items: itemsSchema };
  }
  switch (typeof value) {
    case 'string': {
      const fmt = inferStringFormat(value);
      return {
        type: 'string',
        ...(fmt ? { format: fmt } : {}),
        ...(value.length > 0 && value.length <= 120 ? { example: value } : {}),
      };
    }
    case 'number':
      return {
        type: Number.isInteger(value) ? 'integer' : 'number',
        example: value,
      };
    case 'boolean':
      return { type: 'boolean', example: value };
    case 'object': {
      const obj = value as Record<string, unknown>;
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const [k, v] of Object.entries(obj)) {
        Object.defineProperty(properties, k, {
          value: inferJsonSchemaFromValue(v, maxDepth, depth + 1),
          enumerable: true,
          writable: true,
          configurable: true,
        });
        if (v !== null && v !== undefined) {
          required.push(k);
        }
      }
      return {
        type: 'object',
        properties,
        ...(required.length > 0 ? { required } : {}),
      };
    }
    default:
      return {};
  }
}
