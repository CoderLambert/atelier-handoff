/**
 * @file 将 OpenAPI / JSON Schema 规范化为可安全渲染的树形文档节点模型。
 * @implementation 位于 frontend/src/components/code/，纯 TypeScript 零 React 依赖；支持 properties/required、多层 array items、additionalProperties、allOf/oneOf/anyOf、$ref、enum/default/example/constraints，内置循环引用防护、全局节点预算与循环安全的 rawJson 序列化防卡死。
 * @updated 2026-12-18T23:09:00-08:00
 */

export interface SchemaFieldNode {
  readonly id: string;
  readonly name: string;
  readonly isMapKey?: boolean;
  readonly isBranch?: boolean;
  readonly typeLabel: string;
  readonly format?: string;
  readonly nullable?: boolean;
  readonly required?: boolean;
  readonly deprecated?: boolean;
  readonly readOnly?: boolean;
  readonly writeOnly?: boolean;
  readonly description?: string;
  readonly enumValues?: readonly string[];
  readonly defaultValue?: string;
  readonly exampleValue?: string;
  readonly constraints?: readonly string[];
  readonly children: readonly SchemaFieldNode[];
  readonly truncatedChildrenCount?: number;
}

export interface NormalizedSchemaDocument {
  readonly rootTypeLabel: string;
  readonly rootFormat?: string;
  readonly rootDescription?: string;
  readonly nodes: readonly SchemaFieldNode[];
  readonly totalTopLevelCount: number;
  readonly truncatedCount?: number;
  readonly hasExpandable: boolean;
  readonly rawJson: string;
}

export const MAX_SCHEMA_DEPTH = 10;
export const MAX_SCHEMA_CHILDREN = 200;
export const MAX_TOTAL_SCHEMA_NODES = 1500;
export const MAX_UNION_VARIANTS = 20;
const MAX_RAW_JSON_VISITS = 4000;
const MAX_RAW_JSON_CHARS = 120_000;

type RawSchema = Record<string, unknown>;

interface NodeBudget {
  remaining: number;
}

function isRecord(value: unknown): value is RawSchema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatScalar(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null) return 'null';
  try {
    const serialized = JSON.stringify(value);
    return serialized.length > 80 ? `${serialized.slice(0, 77)}...` : serialized;
  } catch {
    return '[Object]';
  }
}

function extractRefName(ref: string): string {
  const parts = ref.split('/');
  return parts[parts.length - 1] || ref;
}

function safeStringifySchema(value: unknown): string {
  const seen = new WeakSet<object>();
  let visits = 0;
  try {
    const serialized = JSON.stringify(
      value,
      (_key, current: unknown) => {
        if (typeof current === 'object' && current !== null) {
          visits += 1;
          if (visits > MAX_RAW_JSON_VISITS) {
            return '[Truncated]';
          }
          if (seen.has(current)) {
            return '[Circular]';
          }
          seen.add(current);
        }
        return current;
      },
      2,
    );
    if (!serialized) return '{}';
    if (serialized.length > MAX_RAW_JSON_CHARS) {
      return `${serialized.slice(0, MAX_RAW_JSON_CHARS)}\n// ... truncated`;
    }
    return serialized;
  } catch {
    return '{}';
  }
}

function mergeAllOf(schema: RawSchema, visited: WeakSet<object>, depth = 0): RawSchema {
  const allOf = schema.allOf;
  if (!Array.isArray(allOf) || allOf.length === 0 || depth >= MAX_SCHEMA_DEPTH) return schema;

  const mergedProps: RawSchema = isRecord(schema.properties) ? { ...schema.properties } : {};
  const mergedRequired = new Set<string>(
    Array.isArray(schema.required)
      ? schema.required.filter((item): item is string => typeof item === 'string')
      : [],
  );
  let mergedDescription = typeof schema.description === 'string' ? schema.description : undefined;
  let mergedType = schema.type;

  for (const part of allOf) {
    if (!isRecord(part) || visited.has(part)) continue;
    visited.add(part);
    const resolved = mergeAllOf(part, visited, depth + 1);
    if (isRecord(resolved.properties)) {
      Object.assign(mergedProps, resolved.properties);
    }
    if (Array.isArray(resolved.required)) {
      for (const req of resolved.required) {
        if (typeof req === 'string') mergedRequired.add(req);
      }
    }
    if (!mergedDescription && typeof resolved.description === 'string') {
      mergedDescription = resolved.description;
    }
    if (!mergedType && resolved.type !== undefined) {
      mergedType = resolved.type;
    }
  }

  return {
    ...schema,
    type: mergedType ?? (Object.keys(mergedProps).length > 0 ? 'object' : schema.type),
    properties: Object.keys(mergedProps).length > 0 ? mergedProps : schema.properties,
    required: mergedRequired.size > 0 ? [...mergedRequired] : schema.required,
    ...(mergedDescription ? { description: mergedDescription } : {}),
  };
}

function resolveTypeInfo(
  schema: RawSchema,
  visited = new WeakSet<object>(),
  depth = 0,
): {
  readonly typeLabel: string;
  readonly nullable: boolean;
} {
  if (visited.has(schema) || depth >= MAX_SCHEMA_DEPTH) {
    return { typeLabel: 'circular', nullable: Boolean(schema.nullable) };
  }

  if (typeof schema.$ref === 'string') {
    return { typeLabel: extractRefName(schema.$ref), nullable: Boolean(schema.nullable) };
  }

  let nullable = Boolean(schema.nullable);
  const rawType = schema.type;
  let baseType = '';

  if (Array.isArray(rawType)) {
    const nonNull: string[] = [];
    for (const item of rawType) {
      if (item === 'null') {
        nullable = true;
      } else if (typeof item === 'string') {
        nonNull.push(item);
      }
    }
    baseType = nonNull.join(' | ') || 'any';
  } else if (typeof rawType === 'string') {
    baseType = rawType;
  } else if (isRecord(schema.properties) || isRecord(schema.additionalProperties)) {
    baseType = 'object';
  } else if (schema.items !== undefined) {
    baseType = 'array';
  } else if (Array.isArray(schema.oneOf)) {
    baseType = 'oneOf';
  } else if (Array.isArray(schema.anyOf)) {
    baseType = 'anyOf';
  } else if (Array.isArray(schema.enum)) {
    baseType = 'enum';
  } else {
    baseType = 'any';
  }

  if (baseType === 'array' && isRecord(schema.items)) {
    visited.add(schema);
    const mergedItems = visited.has(schema.items)
      ? schema.items
      : mergeAllOf(schema.items, new WeakSet<object>([schema]));
    const itemType = visited.has(schema.items)
      ? { typeLabel: 'circular', nullable: Boolean(schema.items.nullable) }
      : resolveTypeInfo(mergedItems, visited, depth + 1);
    visited.delete(schema);
    const suffix = itemType.nullable ? `${itemType.typeLabel} | null` : itemType.typeLabel;
    return { typeLabel: `array<${suffix}>`, nullable };
  }

  return { typeLabel: baseType, nullable };
}

function extractConstraints(schema: RawSchema): string[] {
  const out: string[] = [];
  if (typeof schema.minLength === 'number') out.push(`minLen: ${schema.minLength}`);
  if (typeof schema.maxLength === 'number') out.push(`maxLen: ${schema.maxLength}`);
  if (typeof schema.minimum === 'number') out.push(`>= ${schema.minimum}`);
  if (typeof schema.maximum === 'number') out.push(`<= ${schema.maximum}`);
  if (typeof schema.exclusiveMinimum === 'number') out.push(`> ${schema.exclusiveMinimum}`);
  if (typeof schema.exclusiveMaximum === 'number') out.push(`< ${schema.exclusiveMaximum}`);
  if (typeof schema.minItems === 'number') out.push(`minItems: ${schema.minItems}`);
  if (typeof schema.maxItems === 'number') out.push(`maxItems: ${schema.maxItems}`);
  if (schema.uniqueItems === true) out.push('unique');
  if (typeof schema.pattern === 'string') {
    const trimmed =
      schema.pattern.length > 36 ? `${schema.pattern.slice(0, 33)}...` : schema.pattern;
    out.push(`/${trimmed}/`);
  }
  return out;
}

function extractChildren(
  rawSchema: RawSchema,
  pathPrefix: string,
  depth: number,
  ancestors: WeakSet<object>,
  budget: NodeBudget,
): { readonly children: SchemaFieldNode[]; readonly truncatedCount: number } {
  if (depth >= MAX_SCHEMA_DEPTH || budget.remaining <= 0) {
    return { children: [], truncatedCount: 0 };
  }

  const schema = mergeAllOf(rawSchema, new WeakSet<object>([rawSchema]));
  const children: SchemaFieldNode[] = [];
  let truncatedCount = 0;

  if (isRecord(schema.properties)) {
    const requiredSet = new Set<string>(
      Array.isArray(schema.required)
        ? schema.required.filter((item): item is string => typeof item === 'string')
        : [],
    );
    const entries = Object.entries(schema.properties);
    const limit = Math.min(entries.length, MAX_SCHEMA_CHILDREN, budget.remaining);
    truncatedCount += Math.max(0, entries.length - limit);

    for (let i = 0; i < limit; i += 1) {
      const entry = entries[i];
      if (!entry) continue;
      budget.remaining -= 1;
      const [propName, propSchema] = entry;
      const nodePath = `${pathPrefix}.__prop__:${propName}`;
      children.push(
        buildFieldNode(propName, propSchema, nodePath, depth + 1, ancestors, budget, {
          required: requiredSet.has(propName),
        }),
      );
    }
  }

  if (isRecord(schema.additionalProperties)) {
    if (budget.remaining > 0) {
      budget.remaining -= 1;
      const mapKeyPath = `${pathPrefix}.__map__`;
      children.push(
        buildFieldNode(
          '<key>',
          schema.additionalProperties,
          mapKeyPath,
          depth + 1,
          ancestors,
          budget,
          {
            isMapKey: true,
          },
        ),
      );
    } else {
      truncatedCount += 1;
    }
  }

  if (isRecord(schema.items) && !isRecord(schema.properties)) {
    const rawItems = schema.items;
    if (!ancestors.has(rawItems)) {
      const itemSchema = mergeAllOf(rawItems, new WeakSet<object>([rawItems]));
      if (
        isRecord(itemSchema.properties) ||
        isRecord(itemSchema.additionalProperties) ||
        isRecord(itemSchema.items) ||
        Array.isArray(itemSchema.oneOf) ||
        Array.isArray(itemSchema.anyOf)
      ) {
        ancestors.add(rawItems);
        const nested = extractChildren(itemSchema, `${pathPrefix}[]`, depth + 1, ancestors, budget);
        ancestors.delete(rawItems);
        children.push(...nested.children);
        truncatedCount += nested.truncatedCount;
      }
    }
  }

  for (const branchKeyword of ['oneOf', 'anyOf'] as const) {
    const rawVariants = schema[branchKeyword];
    if (!Array.isArray(rawVariants) || rawVariants.length === 0) continue;
    const validVariants = rawVariants.filter(isRecord);
    const limit = Math.min(validVariants.length, MAX_UNION_VARIANTS, budget.remaining);
    truncatedCount += Math.max(0, validVariants.length - limit);

    for (let i = 0; i < limit; i += 1) {
      const variant = validVariants[i];
      if (!variant) continue;
      budget.remaining -= 1;
      const title =
        typeof variant.title === 'string' && variant.title.trim()
          ? variant.title.trim()
          : `${branchKeyword} #${i + 1}`;
      children.push(
        buildFieldNode(
          title,
          variant,
          `${pathPrefix}.__${branchKeyword}__[${i}]`,
          depth + 1,
          ancestors,
          budget,
          { isBranch: true },
        ),
      );
    }
  }

  return { children, truncatedCount };
}

function buildFieldNode(
  name: string,
  rawProp: unknown,
  id: string,
  depth: number,
  ancestors: WeakSet<object>,
  budget: NodeBudget,
  flags: {
    readonly required?: boolean;
    readonly isMapKey?: boolean;
    readonly isBranch?: boolean;
  } = {},
): SchemaFieldNode {
  if (!isRecord(rawProp)) {
    return {
      id,
      name,
      typeLabel: typeof rawProp === 'boolean' ? (rawProp ? 'any' : 'never') : 'any',
      required: flags.required,
      isMapKey: flags.isMapKey,
      isBranch: flags.isBranch,
      children: [],
    };
  }

  const isCyclic = ancestors.has(rawProp);
  const resolved = isCyclic ? rawProp : mergeAllOf(rawProp, new WeakSet<object>([rawProp]));
  const { typeLabel, nullable } = resolveTypeInfo(resolved, new WeakSet<object>(), 0);
  const format = typeof resolved.format === 'string' ? resolved.format : undefined;
  const description =
    typeof resolved.description === 'string' ? resolved.description.trim() : undefined;
  const enumValues = Array.isArray(resolved.enum)
    ? resolved.enum.slice(0, 12).map((item) => formatScalar(item))
    : undefined;
  const defaultValue = resolved.default !== undefined ? formatScalar(resolved.default) : undefined;
  const exampleValue = resolved.example !== undefined ? formatScalar(resolved.example) : undefined;
  const constraints = extractConstraints(resolved);

  let children: readonly SchemaFieldNode[] = [];
  let truncatedChildrenCount = 0;

  if (!isCyclic) {
    ancestors.add(rawProp);
    const extracted = extractChildren(resolved, id, depth, ancestors, budget);
    ancestors.delete(rawProp);
    children = extracted.children;
    truncatedChildrenCount = extracted.truncatedCount;
  }

  return {
    id,
    name,
    isMapKey: flags.isMapKey,
    isBranch: flags.isBranch,
    typeLabel,
    ...(format ? { format } : {}),
    ...(nullable ? { nullable: true } : {}),
    ...(flags.required ? { required: true } : {}),
    ...(resolved.deprecated === true ? { deprecated: true } : {}),
    ...(resolved.readOnly === true ? { readOnly: true } : {}),
    ...(resolved.writeOnly === true ? { writeOnly: true } : {}),
    ...(description ? { description } : {}),
    ...(enumValues && enumValues.length > 0 ? { enumValues } : {}),
    ...(defaultValue !== undefined ? { defaultValue } : {}),
    ...(exampleValue !== undefined ? { exampleValue } : {}),
    ...(constraints.length > 0 ? { constraints } : {}),
    children,
    ...(truncatedChildrenCount > 0 ? { truncatedChildrenCount } : {}),
  };
}

function hasAnyExpandable(nodes: readonly SchemaFieldNode[]): boolean {
  return nodes.some((node) => node.children.length > 0);
}

export function normalizeSchemaToTree(input: unknown): NormalizedSchemaDocument | null {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!isRecord(parsed)) return null;

  const resolvedRoot = mergeAllOf(parsed, new WeakSet<object>([parsed]));
  const { typeLabel: rootTypeLabel, nullable } = resolveTypeInfo(
    resolvedRoot,
    new WeakSet<object>(),
    0,
  );
  const rootFormat = typeof resolvedRoot.format === 'string' ? resolvedRoot.format : undefined;
  const rootDescription =
    typeof resolvedRoot.description === 'string' ? resolvedRoot.description.trim() : undefined;

  const ancestors = new WeakSet<object>([parsed]);
  const budget: NodeBudget = { remaining: MAX_TOTAL_SCHEMA_NODES };
  const { children: nodes, truncatedCount } = extractChildren(
    resolvedRoot,
    '$',
    0,
    ancestors,
    budget,
  );

  return {
    rootTypeLabel: nullable ? `${rootTypeLabel} | null` : rootTypeLabel,
    ...(rootFormat ? { rootFormat } : {}),
    ...(rootDescription ? { rootDescription } : {}),
    nodes,
    totalTopLevelCount: nodes.length + truncatedCount,
    ...(truncatedCount > 0 ? { truncatedCount } : {}),
    hasExpandable: hasAnyExpandable(nodes),
    rawJson: safeStringifySchema(parsed),
  };
}
