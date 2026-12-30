/**
 * @file 提供基于 JSON Schema 的拟真请求/响应示例生成工具。
 * @implementation 支持递归深度限制、format/enum/example/default 优先策略以及 `allOf`/`oneOf`/`anyOf` 组合展开。
 * @updated 2026-12-29T23:25:00-08:00
 */
import { asSchemaObject, mergeAllOf, resolveSchemaRef } from './ref-resolver.js';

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
    ? (schema.type.find((t) => t !== 'null') ?? schema.type[0])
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
          Object.defineProperty(result, key, {
            value: generateExampleFromSchema(propSchema, rootDoc, depth + 1, key),
            enumerable: true,
            writable: true,
            configurable: true,
          });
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
