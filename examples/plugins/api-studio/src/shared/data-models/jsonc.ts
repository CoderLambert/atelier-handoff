/**
 * @file 提供 API Studio 数据模型的 JSONC 注释解析与 Schema 智能合并工具。
 * @implementation 提取 JSONC 行内及前置注释写入推断出的 JSON Schema description，并在重新生成时保留已有元数据与校验约束。
 * @updated 2026-12-29T23:25:00-08:00
 */
import { inferJsonSchemaFromValue } from '../schema-engine.js';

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
    const key = keyMatch?.[1];
    if (key !== undefined) {
      // Check trailing // comment outside quotes on the same line
      let inStr = false;
      let escaped = false;
      let trailing = '';
      for (let i = 0; i < line.length - 1; i++) {
        const ch = line[i];
        if (ch === undefined) continue;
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
    const ch = rawText[i];
    if (ch === undefined) continue;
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
    const ch = out[i];
    if (ch === undefined) continue;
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
      while (j < out.length) {
        const ws = out[j];
        if (ws === undefined || !/\s/u.test(ws)) break;
        j++;
      }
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
