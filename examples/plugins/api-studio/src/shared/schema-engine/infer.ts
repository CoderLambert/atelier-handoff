/**
 * @file 提供从 JSON 样本值推断 OpenAPI / JSON Schema 结构与字符串 format 的工具。
 * @implementation 导出的日期、UUID、Email、URI 正则同时供校验器复用，避免规则重复定义。
 * @updated 2026-12-29T23:25:00-08:00
 */

export const ISO_DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/u;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
export const URI_RE = /^https?:\/\/[^\s]+$/iu;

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
