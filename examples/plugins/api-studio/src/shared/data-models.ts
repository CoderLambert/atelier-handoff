/**
 * @file 提供 API Studio 数据模型（Data Models / OpenAPI components.schemas）的核心解析、引用追踪、JSONC 智能生成与类型代码生成工具。
 * @implementation 支持标准 `#/components/schemas/<Name>` 与 Swagger 2.0 `#/definitions/<Name>` 的 RFC 6901 编解码、防环引用递归追踪与重命名级联改写、一键解除关联（dereference）、JSONC 注释提取+智能合并，以及 TypeScript / Zod 类型代码生成。
 * @updated 2026-12-19T21:14:00-08:00
 */
import { inferJsonSchemaFromValue, resolveSchemaRef } from './schema-engine.js';
import type { ApiDataModel, ApiEndpoint, SchemaUsageRef } from './types.js';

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

/**
 * Strip `//` and `/* ... *\/` JSONC comments while extracting inline/preceding comments
 * associated with JSON object keys (for Apifox-style JSON-with-comments -> schema description).
 */
const MAX_JSONC_INPUT_CHARS = 2 * 1024 * 1024;

export function parseJsoncWithComments(rawText: string): {
  value: unknown;
  fieldComments: Map<string, string>;
} {
  if (rawText.length > MAX_JSONC_INPUT_CHARS) {
    throw new Error('JSON/JSONC input exceeds 2 MiB limit.');
  }
  const fieldComments = new Map<string, string>();
  const lines = rawText.split(/\r?\n/u);
  let pendingComment = '';

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      pendingComment = '';
      continue;
    }
    const fullLineComment =
      trimmed.match(/^\/\/\s*(.+)$/u) ?? trimmed.match(/^\/\*\s*(.*?)\s*\*\/$/u);
    if (fullLineComment) {
      const note = fullLineComment[1]?.trim() ?? '';
      if (note) pendingComment = pendingComment ? `${pendingComment} ${note}` : note;
      continue;
    }
    const keyMatch = trimmed.match(/^"((?:[^"\\]|\\.)+)"\s*:/u);
    if (keyMatch) {
      const key = keyMatch[1]!;
      // Check trailing // comment outside quotes on the same line
      let inStr = false;
      let escaped = false;
      let trailing = '';
      for (let i = 0; i < line.length - 1; i++) {
        const ch = line[i]!;
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === '\\' && inStr) {
          escaped = true;
          continue;
        }
        if (ch === '"') {
          inStr = !inStr;
          continue;
        }
        if (!inStr && ch === '/' && line[i + 1] === '/') {
          trailing = line.slice(i + 2).trim();
          break;
        }
        if (!inStr && ch === '/' && line[i + 1] === '*') {
          const endIdx = line.indexOf('*/', i + 2);
          if (endIdx !== -1) {
            trailing = line.slice(i + 2, endIdx).trim();
          }
          break;
        }
      }
      const combined = trailing || pendingComment;
      if (combined && !fieldComments.has(key)) {
        fieldComments.set(key, combined);
      }
      pendingComment = '';
    } else {
      pendingComment = '';
    }
  }

  // Strip comments and trailing commas cleanly while respecting strings
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i]!;
    const next = rawText[i + 1];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < rawText.length && rawText[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < rawText.length - 1 && !(rawText[i] === '*' && rawText[i + 1] === '/')) i++;
      i += 1;
      continue;
    }
    out += ch;
  }
  // Strip trailing commas ONLY outside string literals
  let clean = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < out.length; i++) {
    const ch = out[i]!;
    if (inString) {
      clean += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      clean += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < out.length && /\s/u.test(out[j]!)) j++;
      if (out[j] === '}' || out[j] === ']') {
        continue;
      }
    }
    clean += ch;
  }
  const value = JSON.parse(clean);
  return { value, fieldComments };
}

function applyFieldComments(
  schema: Record<string, unknown>,
  fieldComments: Map<string, string>,
  depth = 0,
): Record<string, unknown> {
  if (depth > 16) return schema;
  const props = schema.properties;
  if (props && typeof props === 'object' && !Array.isArray(props)) {
    for (const [key, propVal] of Object.entries(props as Record<string, unknown>)) {
      if (propVal && typeof propVal === 'object' && !Array.isArray(propVal)) {
        const propObj = propVal as Record<string, unknown>;
        const comment = fieldComments.get(key);
        if (comment && typeof propObj.description !== 'string') {
          propObj.description = comment;
        }
        applyFieldComments(propObj, fieldComments, depth + 1);
      }
    }
  }
  if (schema.items && typeof schema.items === 'object' && !Array.isArray(schema.items)) {
    applyFieldComments(schema.items as Record<string, unknown>, fieldComments, depth + 1);
  }
  return schema;
}

/** Infer a JSON Schema from raw JSON/JSONC text, preserving comments as field descriptions. */
export function inferSchemaFromJsonc(rawText: string): Record<string, unknown> {
  const { value, fieldComments } = parseJsoncWithComments(rawText);
  const inferred = inferJsonSchemaFromValue(value);
  return applyFieldComments(inferred, fieldComments);
}

/**
 * Smart-merge an incoming generated schema with an existing schema, preserving existing
 * `description`, `example`, `enum`, `format`, `nullable`, and validation bounds when present.
 */
export function smartMergeSchemas(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  depth = 0,
): Record<string, unknown> {
  if (depth > 16) return structuredClone(incoming);
  const merged = structuredClone(incoming);
  const preserveKeys = [
    'description',
    'example',
    'default',
    'format',
    'enum',
    'pattern',
    'minimum',
    'maximum',
    'minLength',
    'maxLength',
    'minItems',
    'maxItems',
    'nullable',
  ] as const;

  for (const key of preserveKeys) {
    if (merged[key] === undefined && existing[key] !== undefined) {
      merged[key] = structuredClone(existing[key]);
    }
  }

  if (
    merged.properties &&
    typeof merged.properties === 'object' &&
    !Array.isArray(merged.properties) &&
    existing.properties &&
    typeof existing.properties === 'object' &&
    !Array.isArray(existing.properties)
  ) {
    const existingProps = existing.properties as Record<string, unknown>;
    const mergedProps = merged.properties as Record<string, unknown>;
    for (const [pk, pv] of Object.entries(mergedProps)) {
      const ev = Object.prototype.hasOwnProperty.call(existingProps, pk)
        ? existingProps[pk]
        : undefined;
      if (
        pv &&
        typeof pv === 'object' &&
        !Array.isArray(pv) &&
        ev &&
        typeof ev === 'object' &&
        !Array.isArray(ev)
      ) {
        Object.defineProperty(mergedProps, pk, {
          value: smartMergeSchemas(
            ev as Record<string, unknown>,
            pv as Record<string, unknown>,
            depth + 1,
          ),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
  }

  if (
    merged.items &&
    typeof merged.items === 'object' &&
    !Array.isArray(merged.items) &&
    existing.items &&
    typeof existing.items === 'object' &&
    !Array.isArray(existing.items)
  ) {
    merged.items = smartMergeSchemas(
      existing.items as Record<string, unknown>,
      merged.items as Record<string, unknown>,
      depth + 1,
    );
  }

  return merged;
}

function createUniqueIdentifierResolver(): (rawName: string) => string {
  const rawToId = new Map<string, string>();
  const usedIds = new Set<string>();
  return (rawName: string): string => {
    const existing = rawToId.get(rawName);
    if (existing) return existing;
    const base = sanitizeTsIdentifier(rawName);
    let candidate = base;
    let suffix = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base}${suffix}`;
      suffix += 1;
    }
    rawToId.set(rawName, candidate);
    usedIds.add(candidate);
    return candidate;
  };
}

function sanitizeTsIdentifier(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_$]+/gu, '_').replace(/^_+|_+$/gu, '');
  if (!cleaned) return 'Model';
  const pascal = cleaned
    .split('_')
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('');
  return /^[0-9]/u.test(pascal) ? `M_${pascal}` : pascal;
}

function formatTsKey(key: string): string {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/u.test(key) ? key : JSON.stringify(key);
}

/** Generate TypeScript interfaces/types for a Data Model and its transitively referenced models. */
export function generateTypeScriptFromSchema(
  modelName: string,
  schema: Record<string, unknown>,
  rootDoc?: Record<string, unknown>,
): string {
  const resolveId = createUniqueIdentifierResolver();
  const emitted = new Set<string>();
  const blocks: string[] = [];
  const queue: Array<{ name: string; schema: Record<string, unknown> }> = [
    { name: modelName, schema },
  ];

  const componentsMap =
    rootDoc &&
    typeof rootDoc.components === 'object' &&
    rootDoc.components &&
    typeof (rootDoc.components as Record<string, unknown>).schemas === 'object'
      ? ((rootDoc.components as Record<string, unknown>).schemas as Record<
          string,
          Record<string, unknown>
        >)
      : undefined;

  function enqueueRef(refName: string): string {
    const tsName = resolveId(refName);
    if (
      !emitted.has(refName) &&
      componentsMap &&
      Object.prototype.hasOwnProperty.call(componentsMap, refName)
    ) {
      const target = componentsMap[refName];
      if (target && typeof target === 'object' && !Array.isArray(target)) {
        queue.push({ name: refName, schema: target });
      }
    }
    return tsName;
  }

  function renderType(node: unknown, indent: string, depth = 0): string {
    if (depth > 10 || !node || typeof node !== 'object' || Array.isArray(node)) return 'unknown';
    const obj = node as Record<string, unknown>;

    let base: string;
    if (typeof obj.$ref === 'string') {
      const refName = extractRefSchemaName(obj.$ref);
      base = refName ? enqueueRef(refName) : 'unknown';
    } else if (Array.isArray(obj.enum) && obj.enum.length > 0) {
      base = obj.enum.map((v) => JSON.stringify(v)).join(' | ');
    } else if (Array.isArray(obj.allOf) && obj.allOf.length > 0) {
      base = obj.allOf.map((sub) => renderType(sub, indent, depth + 1)).join(' & ');
    } else if (Array.isArray(obj.oneOf) && obj.oneOf.length > 0) {
      base = obj.oneOf.map((sub) => renderType(sub, indent, depth + 1)).join(' | ');
    } else if (Array.isArray(obj.anyOf) && obj.anyOf.length > 0) {
      base = obj.anyOf.map((sub) => renderType(sub, indent, depth + 1)).join(' | ');
    } else {
      const rawType = Array.isArray(obj.type)
        ? obj.type.find((t) => typeof t === 'string' && t !== 'null')
        : obj.type;
      switch (rawType) {
        case 'string':
          base = 'string';
          break;
        case 'number':
        case 'integer':
          base = 'number';
          break;
        case 'boolean':
          base = 'boolean';
          break;
        case 'null':
          base = 'null';
          break;
        case 'array': {
          const itemType = renderType(obj.items, indent, depth + 1);
          base =
            itemType.includes(' | ') || itemType.includes(' & ')
              ? `Array<${itemType}>`
              : `${itemType}[]`;
          break;
        }
        case 'object':
        default: {
          const props = obj.properties;
          if (
            props &&
            typeof props === 'object' &&
            !Array.isArray(props) &&
            Object.keys(props).length > 0
          ) {
            const reqSet = new Set(
              Array.isArray(obj.required)
                ? obj.required.filter((r): r is string => typeof r === 'string')
                : [],
            );
            const nextIndent = `${indent}  `;
            const lines = Object.entries(props as Record<string, unknown>).map(([k, v]) => {
              const propObj =
                v && typeof v === 'object' && !Array.isArray(v)
                  ? (v as Record<string, unknown>)
                  : null;
              const desc =
                typeof propObj?.description === 'string' && propObj.description.trim()
                  ? `${nextIndent}/** ${propObj.description.trim().replace(/\*\//gu, '* /')} */\n`
                  : '';
              const opt = reqSet.has(k) ? '' : '?';
              return `${desc}${nextIndent}${formatTsKey(k)}${opt}: ${renderType(v, nextIndent, depth + 1)};`;
            });
            base = `{\n${lines.join('\n')}\n${indent}}`;
          } else if (rawType === 'object') {
            base = 'Record<string, unknown>';
          } else {
            base = 'unknown';
          }
          break;
        }
      }
    }

    const isNullable =
      obj.nullable === true || (Array.isArray(obj.type) && obj.type.includes('null'));
    if (isNullable && base !== 'null' && !base.endsWith('| null')) {
      return `${base} | null`;
    }
    return base;
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (emitted.has(current.name)) continue;
    emitted.add(current.name);
    const tsName = resolveId(current.name);
    const desc =
      typeof current.schema.description === 'string' && current.schema.description.trim()
        ? `/** ${current.schema.description.trim().replace(/\*\//gu, '* /')} */\n`
        : '';
    const isPlainObject =
      !current.schema.$ref &&
      !Array.isArray(current.schema.allOf) &&
      !Array.isArray(current.schema.oneOf) &&
      !Array.isArray(current.schema.anyOf) &&
      !Array.isArray(current.schema.enum) &&
      current.schema.properties &&
      typeof current.schema.properties === 'object' &&
      !Array.isArray(current.schema.properties) &&
      Object.keys(current.schema.properties as Record<string, unknown>).length > 0 &&
      current.schema.nullable !== true;

    const rendered = renderType(current.schema, '');
    if (isPlainObject) {
      blocks.push(`${desc}export interface ${tsName} ${rendered}`);
    } else {
      blocks.push(`${desc}export type ${tsName} = ${rendered};`);
    }
  }

  return blocks.join('\n\n');
}

/** Generate a Zod schema definition for a Data Model (with allOf, transitive deps, and cycle-safe z.lazy). */
export function generateZodFromSchema(
  modelName: string,
  schema: Record<string, unknown>,
  rootDoc?: Record<string, unknown>,
): string {
  const resolveId = createUniqueIdentifierResolver();
  const emittedOrder: string[] = [];
  const emittedSet = new Set<string>();
  const visitingSet = new Set<string>();
  const cyclicModels = new Set<string>();
  const modelSchemas = new Map<string, Record<string, unknown>>();
  modelSchemas.set(modelName, schema);

  const schemaMap = (
    rootDoc &&
    typeof rootDoc === 'object' &&
    rootDoc.components &&
    typeof rootDoc.components === 'object' &&
    (rootDoc.components as Record<string, unknown>).schemas &&
    typeof (rootDoc.components as Record<string, unknown>).schemas === 'object'
      ? (rootDoc.components as Record<string, unknown>).schemas
      : undefined
  ) as Record<string, Record<string, unknown>> | undefined;

  function collectDeps(name: string, node: Record<string, unknown>): void {
    if (emittedSet.has(name)) return;
    if (visitingSet.has(name)) {
      cyclicModels.add(name);
      return;
    }
    visitingSet.add(name);
    const refs = collectSchemaRefs(node);
    for (const refName of refs) {
      if (refName === name) {
        cyclicModels.add(name);
        continue;
      }
      if (visitingSet.has(refName)) {
        cyclicModels.add(refName);
        continue;
      }
      if (
        schemaMap &&
        Object.prototype.hasOwnProperty.call(schemaMap, refName) &&
        schemaMap[refName] &&
        typeof schemaMap[refName] === 'object'
      ) {
        modelSchemas.set(refName, schemaMap[refName]!);
        collectDeps(refName, schemaMap[refName]!);
      }
    }
    visitingSet.delete(name);
    emittedSet.add(name);
    emittedOrder.push(name);
  }

  collectDeps(modelName, schema);

  function renderZod(node: unknown, indent: string, currentModel: string, depth = 0): string {
    if (depth > 8 || !node || typeof node !== 'object' || Array.isArray(node)) return 'z.unknown()';
    const obj = node as Record<string, unknown>;
    let expr: string;

    if (typeof obj.$ref === 'string') {
      const refName = extractRefSchemaName(obj.$ref);
      if (refName && modelSchemas.has(refName)) {
        const refVar = `${resolveId(refName)}Schema`;
        const needsLazy =
          refName === currentModel ||
          cyclicModels.has(refName) ||
          emittedOrder.indexOf(refName) > emittedOrder.indexOf(currentModel);
        expr = needsLazy ? `z.lazy(() => ${refVar})` : refVar;
      } else {
        expr = 'z.unknown()';
      }
    } else if (Array.isArray(obj.allOf) && obj.allOf.length > 0) {
      const parts = obj.allOf.map((s) => renderZod(s, indent, currentModel, depth + 1));
      expr = parts.reduce((acc, cur) => `${acc}.and(${cur})`);
    } else if (Array.isArray(obj.enum) && obj.enum.length > 0) {
      const allStrings = obj.enum.every((v) => typeof v === 'string');
      expr = allStrings
        ? `z.enum([${obj.enum.map((v) => JSON.stringify(v)).join(', ')}])`
        : `z.union([${obj.enum.map((v) => `z.literal(${JSON.stringify(v)})`).join(', ')}])`;
    } else if (Array.isArray(obj.oneOf) && obj.oneOf.length > 1) {
      expr = `z.union([${obj.oneOf.map((s) => renderZod(s, indent, currentModel, depth + 1)).join(', ')}])`;
    } else if (Array.isArray(obj.anyOf) && obj.anyOf.length > 1) {
      expr = `z.union([${obj.anyOf.map((s) => renderZod(s, indent, currentModel, depth + 1)).join(', ')}])`;
    } else {
      const rawType = Array.isArray(obj.type)
        ? obj.type.find((t) => typeof t === 'string' && t !== 'null')
        : obj.type;
      switch (rawType) {
        case 'string': {
          expr = 'z.string()';
          if (obj.format === 'email') expr += '.email()';
          else if (obj.format === 'uuid') expr += '.uuid()';
          else if (obj.format === 'uri' || obj.format === 'url') expr += '.url()';
          if (typeof obj.minLength === 'number') expr += `.min(${obj.minLength})`;
          if (typeof obj.maxLength === 'number') expr += `.max(${obj.maxLength})`;
          if (
            typeof obj.pattern === 'string' &&
            obj.pattern.length > 0 &&
            obj.pattern.length <= 256
          ) {
            expr += `.regex(new RegExp(${JSON.stringify(obj.pattern)}))`;
          }
          break;
        }
        case 'integer':
        case 'number': {
          expr = rawType === 'integer' ? 'z.number().int()' : 'z.number()';
          if (typeof obj.minimum === 'number') expr += `.min(${obj.minimum})`;
          if (typeof obj.maximum === 'number') expr += `.max(${obj.maximum})`;
          break;
        }
        case 'boolean':
          expr = 'z.boolean()';
          break;
        case 'null':
          expr = 'z.null()';
          break;
        case 'array':
          expr = `z.array(${renderZod(obj.items, indent, currentModel, depth + 1)})`;
          if (typeof obj.minItems === 'number') expr += `.min(${obj.minItems})`;
          if (typeof obj.maxItems === 'number') expr += `.max(${obj.maxItems})`;
          break;
        case 'object':
        default: {
          const props = obj.properties;
          if (
            props &&
            typeof props === 'object' &&
            !Array.isArray(props) &&
            Object.keys(props).length > 0
          ) {
            const reqSet = new Set(
              Array.isArray(obj.required)
                ? obj.required.filter((r): r is string => typeof r === 'string')
                : [],
            );
            const nextIndent = `${indent}  `;
            const lines = Object.entries(props as Record<string, unknown>).map(([k, v]) => {
              let child = renderZod(v, nextIndent, currentModel, depth + 1);
              if (!reqSet.has(k)) child += '.optional()';
              return `${nextIndent}${formatTsKey(k)}: ${child},`;
            });
            expr = `z.object({\n${lines.join('\n')}\n${indent}})`;
          } else {
            expr = 'z.record(z.string(), z.unknown())';
          }
          break;
        }
      }
    }

    if (obj.nullable === true || (Array.isArray(obj.type) && obj.type.includes('null'))) {
      if (!expr.endsWith('.nullable()')) expr += '.nullable()';
    }
    return expr;
  }

  const blocks: string[] = ["import { z } from 'zod';"];
  for (const name of emittedOrder) {
    const def = modelSchemas.get(name);
    if (!def) continue;
    const id = resolveId(name);
    const vName = `${id}Schema`;
    const isCyclic = cyclicModels.has(name);
    const body = renderZod(def, '', name);
    blocks.push(
      isCyclic
        ? `export const ${vName}: z.ZodTypeAny = ${body};`
        : `export const ${vName} = ${body};`,
    );
  }
  const rootId = resolveId(modelName);
  blocks.push(`export type ${rootId} = z.infer<typeof ${rootId}Schema>;`);
  return blocks.join('\n\n');
}
