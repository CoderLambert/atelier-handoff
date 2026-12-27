/**
 * @file 提供 Design View JSON Schema 与可视化字段树之间的双向转换与类型定义。
 * @implementation 封装 FieldType / SchemaFieldNode 模型、节点 ID 生成及 schemaToFieldNodes / fieldNodesToSchema 序列化逻辑。
 * @updated 2026-12-26T19:52:00-08:00
 */
import { extractRefSchemaName, makeSchemaRef } from '../../../shared/data-models.js';
import type { EndpointParameterLocation } from '../../../shared/types.js';

export type FieldType = 'string' | 'integer' | 'number' | 'boolean' | 'object' | 'array' | '$ref';

export interface SchemaFieldNode {
  id: string;
  name: string;
  type: FieldType;
  required: boolean;
  nullable: boolean;
  format: string;
  refName?: string;
  description: string;
  enumText: string;
  minLength?: string;
  maxLength?: string;
  pattern?: string;
  minimum?: string;
  maximum?: string;
  multipleOf?: string;
  minItems?: string;
  maxItems?: string;
  children: SchemaFieldNode[];
}

export const FIELD_TYPES: readonly FieldType[] = [
  'string',
  'integer',
  'number',
  'boolean',
  'object',
  'array',
  '$ref',
];
export const STRING_FORMATS = ['', 'email', 'uuid', 'date-time', 'date', 'uri', 'ipv4'] as const;
export const PARAM_LOCATIONS: readonly EndpointParameterLocation[] = [
  'path',
  'query',
  'header',
  'cookie',
];

export function makeNodeId(): string {
  return `sf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeFieldType(raw: unknown): FieldType {
  const t = Array.isArray(raw) ? raw.find((x) => x !== 'null') : raw;
  if (
    t === 'string' ||
    t === 'integer' ||
    t === 'number' ||
    t === 'boolean' ||
    t === 'object' ||
    t === 'array'
  ) {
    return t;
  }
  return 'string';
}

export function schemaToFieldNodes(
  schema: Record<string, unknown> | undefined,
  depth = 0,
): SchemaFieldNode[] {
  if (!schema || typeof schema !== 'object' || depth > 6) return [];
  const props = schema.properties;
  if (!props || typeof props !== 'object' || Array.isArray(props)) return [];
  const reqSet = new Set(
    Array.isArray(schema.required)
      ? schema.required.filter((x): x is string => typeof x === 'string')
      : [],
  );
  const nodes: SchemaFieldNode[] = [];
  for (const [name, rawProp] of Object.entries(props as Record<string, unknown>)) {
    const p =
      rawProp && typeof rawProp === 'object' && !Array.isArray(rawProp)
        ? (rawProp as Record<string, unknown>)
        : {};
    const refName = typeof p.$ref === 'string' ? (extractRefSchemaName(p.$ref) ?? '') : '';
    const type: FieldType = refName
      ? '$ref'
      : normalizeFieldType(p.type ?? (p.properties ? 'object' : p.items ? 'array' : 'string'));
    const nullable = p.nullable === true || (Array.isArray(p.type) && p.type.includes('null'));
    const enumText = Array.isArray(p.enum) ? p.enum.map((v) => String(v)).join(', ') : '';
    let children: SchemaFieldNode[] = [];
    if (type === 'object') {
      children = schemaToFieldNodes(p, depth + 1);
    } else if (
      type === 'array' &&
      p.items &&
      typeof p.items === 'object' &&
      !Array.isArray(p.items)
    ) {
      const itemsObj = p.items as Record<string, unknown>;
      if (itemsObj.properties) {
        children = schemaToFieldNodes(itemsObj, depth + 1);
      }
    }
    nodes.push({
      id: makeNodeId(),
      name,
      type,
      required: reqSet.has(name),
      nullable,
      format: typeof p.format === 'string' ? p.format : '',
      ...(refName ? { refName } : {}),
      description: typeof p.description === 'string' ? p.description : '',
      enumText,
      minLength: typeof p.minLength === 'number' ? String(p.minLength) : '',
      maxLength: typeof p.maxLength === 'number' ? String(p.maxLength) : '',
      pattern: typeof p.pattern === 'string' ? p.pattern : '',
      minimum: typeof p.minimum === 'number' ? String(p.minimum) : '',
      maximum: typeof p.maximum === 'number' ? String(p.maximum) : '',
      multipleOf: typeof p.multipleOf === 'number' ? String(p.multipleOf) : '',
      minItems: typeof p.minItems === 'number' ? String(p.minItems) : '',
      maxItems: typeof p.maxItems === 'number' ? String(p.maxItems) : '',
      children,
    });
  }
  return nodes;
}

export function parseOptionalNumber(raw: string | undefined): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const n = Number(raw.trim());
  return Number.isFinite(n) ? n : undefined;
}

export function fieldNodesToSchema(
  nodes: readonly SchemaFieldNode[],
  disallowAdditionalProperties: boolean,
): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];

  for (const node of nodes) {
    const cleanName = node.name.trim();
    if (!cleanName) continue;
    if (node.required) required.push(cleanName);

    if (node.type === '$ref' && node.refName?.trim()) {
      const refObj: Record<string, unknown> = { $ref: makeSchemaRef(node.refName.trim()) };
      if (node.nullable) refObj.nullable = true;
      if (node.description.trim()) refObj.description = node.description.trim();
      Object.defineProperty(properties, cleanName, {
        value: refObj,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      continue;
    }

    const fieldSchema: Record<string, unknown> = {
      type: node.type === '$ref' ? 'object' : node.type,
    };
    if (node.nullable) fieldSchema.nullable = true;
    if (node.description.trim()) fieldSchema.description = node.description.trim();

    if (node.enumText.trim()) {
      const parsedEnum = node.enumText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((token) => {
          if (node.type === 'integer' || node.type === 'number') {
            const n = Number(token);
            return Number.isFinite(n) ? n : token;
          }
          if (node.type === 'boolean') {
            if (token === 'true') return true;
            if (token === 'false') return false;
          }
          return token;
        });
      if (parsedEnum.length > 0) fieldSchema.enum = parsedEnum;
    }

    if (node.type === 'string') {
      if (node.format) fieldSchema.format = node.format;
      const minLen = parseOptionalNumber(node.minLength);
      const maxLen = parseOptionalNumber(node.maxLength);
      if (minLen !== undefined && minLen >= 0) fieldSchema.minLength = Math.trunc(minLen);
      if (maxLen !== undefined && maxLen >= 0) fieldSchema.maxLength = Math.trunc(maxLen);
      if (node.pattern?.trim()) fieldSchema.pattern = node.pattern.trim();
    } else if (node.type === 'integer' || node.type === 'number') {
      const min = parseOptionalNumber(node.minimum);
      const max = parseOptionalNumber(node.maximum);
      const mult = parseOptionalNumber(node.multipleOf);
      if (min !== undefined) fieldSchema.minimum = min;
      if (max !== undefined) fieldSchema.maximum = max;
      if (mult !== undefined && mult > 0) fieldSchema.multipleOf = mult;
    } else if (node.type === 'array') {
      const minItems = parseOptionalNumber(node.minItems);
      const maxItems = parseOptionalNumber(node.maxItems);
      if (minItems !== undefined && minItems >= 0) fieldSchema.minItems = Math.trunc(minItems);
      if (maxItems !== undefined && maxItems >= 0) fieldSchema.maxItems = Math.trunc(maxItems);
      fieldSchema.items =
        node.children.length > 0
          ? fieldNodesToSchema(node.children, disallowAdditionalProperties)
          : { type: 'string' };
    } else if (node.type === 'object') {
      const childObj = fieldNodesToSchema(node.children, disallowAdditionalProperties);
      fieldSchema.properties = childObj.properties;
      if (Array.isArray(childObj.required) && childObj.required.length > 0) {
        fieldSchema.required = childObj.required;
      }
      if (disallowAdditionalProperties) {
        fieldSchema.additionalProperties = false;
      }
    }

    Object.defineProperty(properties, cleanName, {
      value: fieldSchema,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    ...(disallowAdditionalProperties ? { additionalProperties: false } : {}),
  };
}
