/**
 * @file 提供 API Studio 数据模型的 TypeScript 与 Zod 类型代码生成工具。
 * @implementation 基于模型 `$ref` 依赖图生成唯一标识符、传递依赖接口，以及支持循环引用的 `z.lazy` Zod schema。
 * @updated 2026-12-29T23:25:00-08:00
 */
import { collectSchemaRefs, extractRefSchemaName } from './refs.js';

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
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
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
    const current = queue.shift();
    if (!current) continue;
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
      if (schemaMap && Object.prototype.hasOwnProperty.call(schemaMap, refName)) {
        const targetSchema = schemaMap[refName];
        if (targetSchema && typeof targetSchema === 'object') {
          modelSchemas.set(refName, targetSchema);
          collectDeps(refName, targetSchema);
        }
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
