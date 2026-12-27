/**
 * @file 基于 GraphQL Introspection Schema 生成操作模板、字段片段与检索命中结果。
 * @implementation 受最大节点数与深度上限约束，自动构造示例变量与选中集。
 * @updated 2026-12-26T19:35:00-08:00
 */
import {
  formatGraphqlTypeRef,
  getSchemaType,
  unwrapGraphqlTypeRef,
  type GraphqlGeneratedOperation,
  type GraphqlInputValue,
  type GraphqlSchemaField,
  type GraphqlSchemaModel,
  type GraphqlSchemaSearchHit,
  type GraphqlTypeRef,
} from './schema.js';

const MAX_GENERATED_NODES = 80;

function toPascalCase(name: string): string {
  const parts = name.split(/[^A-Za-z0-9]+/u).filter(Boolean);
  if (parts.length === 0) return 'Operation';
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
}

function buildSampleValueForTypeRef(
  schema: GraphqlSchemaModel,
  ref: GraphqlTypeRef,
  visitedInputs: Set<string>,
  depth = 0,
): unknown {
  if (depth > 4) return null;
  if (ref.kind === 'NON_NULL') {
    return ref.ofType ? buildSampleValueForTypeRef(schema, ref.ofType, visitedInputs, depth) : null;
  }
  if (ref.kind === 'LIST') {
    const inner = ref.ofType
      ? buildSampleValueForTypeRef(schema, ref.ofType, visitedInputs, depth + 1)
      : '';
    return [inner];
  }
  const typeName = ref.name ?? '';
  const namedType = getSchemaType(schema, typeName);
  if (ref.kind === 'SCALAR' || !namedType) {
    switch (typeName) {
      case 'Int':
        return 0;
      case 'Float':
        return 0.0;
      case 'Boolean':
        return false;
      case 'ID':
        return '1';
      case 'String':
        return '';
      default:
        return '';
    }
  }

  if (namedType.kind === 'ENUM') {
    return namedType.enumValues[0]?.name ?? '';
  }
  if (namedType.kind === 'INPUT_OBJECT') {
    if (visitedInputs.has(typeName) || depth >= 3) {
      return {};
    }
    const nextVisited = new Set(visitedInputs);
    nextVisited.add(typeName);
    const obj: Record<string, unknown> = {};
    for (const field of namedType.inputFields.slice(0, 20)) {
      obj[field.name] = parseDefaultOrSample(schema, field, nextVisited, depth + 1);
    }
    return obj;
  }
  return '';
}

function parseDefaultOrSample(
  schema: GraphqlSchemaModel,
  inputVal: GraphqlInputValue,
  visitedInputs: Set<string>,
  depth = 0,
): unknown {
  if (typeof inputVal.defaultValue === 'string' && inputVal.defaultValue.trim()) {
    const raw = inputVal.defaultValue.trim();
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      const unwrapped = unwrapGraphqlTypeRef(inputVal.type);
      const named = getSchemaType(schema, unwrapped.name);
      if (named?.kind === 'ENUM' && /^[A-Za-z_][A-Za-z0-9_]*$/u.test(raw)) {
        return raw;
      }
    }
  }
  return buildSampleValueForTypeRef(schema, inputVal.type, visitedInputs, depth);
}

function buildSelectionSetLines(
  schema: GraphqlSchemaModel,
  typeName: string,
  indentLevel: number,
  maxDepth: number,
  visitedTypes: Set<string>,
  budget: { remaining: number },
): string[] {
  const named = getSchemaType(schema, typeName);
  if (!named) return [];
  if (named.kind === 'SCALAR' || named.kind === 'ENUM') return [];

  const pad = '  '.repeat(indentLevel);

  if (named.kind === 'UNION') {
    const lines: string[] = [`${pad}__typename`];
    for (const possibleName of named.possibleTypes.slice(0, 4)) {
      if (budget.remaining <= 0) break;
      if (visitedTypes.has(possibleName)) continue;
      const nextVisited = new Set(visitedTypes);
      nextVisited.add(possibleName);
      const subLines = buildSelectionSetLines(
        schema,
        possibleName,
        indentLevel + 1,
        maxDepth,
        nextVisited,
        budget,
      );
      if (subLines.length > 0) {
        budget.remaining -= 1;
        lines.push(`${pad}... on ${possibleName} {`);
        lines.push(...subLines);
        lines.push(`${pad}}`);
      }
    }
    return lines;
  }

  if (named.kind !== 'OBJECT' && named.kind !== 'INTERFACE') return [];

  const scalarFields: GraphqlSchemaField[] = [];
  const compositeFields: GraphqlSchemaField[] = [];
  for (const field of named.fields) {
    const leaf = unwrapGraphqlTypeRef(field.type);
    const target = getSchemaType(schema, leaf.name);
    if (!target || target.kind === 'SCALAR' || target.kind === 'ENUM') {
      scalarFields.push(field);
    } else if (field.args.length === 0) {
      compositeFields.push(field);
    }
  }

  const lines: string[] = [];
  for (const sf of scalarFields.slice(0, 14)) {
    if (budget.remaining <= 0) break;
    budget.remaining -= 1;
    lines.push(`${pad}${sf.name}`);
  }

  if (indentLevel - 1 < maxDepth) {
    for (const cf of compositeFields.slice(0, 5)) {
      if (budget.remaining <= 0) break;
      const leaf = unwrapGraphqlTypeRef(cf.type);
      if (visitedTypes.has(leaf.name)) continue;
      const nextVisited = new Set(visitedTypes);
      nextVisited.add(leaf.name);
      const subLines = buildSelectionSetLines(
        schema,
        leaf.name,
        indentLevel + 1,
        maxDepth,
        nextVisited,
        budget,
      );
      if (subLines.length > 0) {
        budget.remaining -= 1;
        lines.push(`${pad}${cf.name} {`);
        lines.push(...subLines);
        lines.push(`${pad}}`);
      }
    }
  }

  if (lines.length === 0) {
    lines.push(`${pad}__typename`);
  }
  return lines;
}

export function generateGraphqlFieldSnippet(
  schema: GraphqlSchemaModel,
  field: GraphqlSchemaField,
  options?: { maxDepth?: number },
): string {
  const maxDepth = Math.min(Math.max(options?.maxDepth ?? 2, 1), 4);
  const argsList =
    field.args.length > 0 ? `(${field.args.map((a) => `${a.name}: $${a.name}`).join(', ')})` : '';
  const leaf = unwrapGraphqlTypeRef(field.type);
  const target = getSchemaType(schema, leaf.name);
  if (!target || target.kind === 'SCALAR' || target.kind === 'ENUM') {
    return `${field.name}${argsList}`;
  }
  const budget = { remaining: MAX_GENERATED_NODES };
  const visited = new Set<string>([leaf.name]);
  const subLines = buildSelectionSetLines(schema, leaf.name, 1, maxDepth, visited, budget);
  return `${field.name}${argsList} {\n${subLines.join('\n')}\n}`;
}

export function insertGraphqlFieldSnippet(
  existingQuery: string,
  snippet: string,
  rootKind: 'query' | 'mutation' | 'subscription' = 'query',
  field?: GraphqlSchemaField,
): string {
  const indented = snippet
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n');
  const trimmed = existingQuery.trim();
  if (!trimmed) {
    const varDecls = field?.args?.length
      ? `(${field.args.map((a) => `$${a.name}: ${formatGraphqlTypeRef(a.type)}`).join(', ')})`
      : '';
    const opName = field?.name ? ` ${toPascalCase(field.name)}` : '';
    return `${rootKind}${opName}${varDecls} {\n${indented}\n}`;
  }
  const lastBrace = trimmed.lastIndexOf('}');
  if (lastBrace > 0) {
    const before = trimmed.slice(0, lastBrace).trimEnd();
    const after = trimmed.slice(lastBrace);
    return `${before}\n${indented}\n${after}`;
  }
  return `${rootKind} {\n${indented}\n}`;
}

export function generateGraphqlOperation(
  schema: GraphqlSchemaModel,
  rootKind: 'query' | 'mutation' | 'subscription',
  fieldName: string,
  options?: { maxDepth?: number },
): GraphqlGeneratedOperation | null {
  const list =
    rootKind === 'query'
      ? schema.queries
      : rootKind === 'mutation'
        ? schema.mutations
        : schema.subscriptions;
  const field = list.find((f) => f.name === fieldName);
  if (!field) return null;

  const maxDepth = Math.min(Math.max(options?.maxDepth ?? 2, 1), 4);
  const operationName = toPascalCase(field.name);

  const varDecls: string[] = [];
  const argBindings: string[] = [];
  const sampleVars: Record<string, unknown> = {};

  for (const arg of field.args) {
    varDecls.push(`$${arg.name}: ${formatGraphqlTypeRef(arg.type)}`);
    argBindings.push(`${arg.name}: $${arg.name}`);
    sampleVars[arg.name] = parseDefaultOrSample(schema, arg, new Set<string>(), 0);
  }

  const headerVars = varDecls.length > 0 ? `(${varDecls.join(', ')})` : '';
  const callArgs = argBindings.length > 0 ? `(${argBindings.join(', ')})` : '';

  const leaf = unwrapGraphqlTypeRef(field.type);
  const target = getSchemaType(schema, leaf.name);
  let query: string;
  if (!target || target.kind === 'SCALAR' || target.kind === 'ENUM') {
    query = `${rootKind} ${operationName}${headerVars} {\n  ${field.name}${callArgs}\n}`;
  } else {
    const budget = { remaining: MAX_GENERATED_NODES };
    const visited = new Set<string>([leaf.name]);
    const subLines = buildSelectionSetLines(schema, leaf.name, 2, maxDepth, visited, budget);
    query = `${rootKind} ${operationName}${headerVars} {\n  ${field.name}${callArgs} {\n${subLines.join('\n')}\n  }\n}`;
  }

  const variables = Object.keys(sampleVars).length > 0 ? JSON.stringify(sampleVars, null, 2) : '';
  return { operationName, query, variables };
}

export function searchGraphqlSchema(
  schema: GraphqlSchemaModel,
  rawQuery: string,
  limit = 60,
): GraphqlSchemaSearchHit[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  const hits: GraphqlSchemaSearchHit[] = [];

  const matchText = (...parts: Array<string | undefined>): boolean =>
    parts.some((p) => Boolean(p && p.toLowerCase().includes(q)));

  const pushRootFields = (
    category: 'query' | 'mutation' | 'subscription',
    fields: readonly GraphqlSchemaField[],
  ): void => {
    for (const f of fields) {
      if (hits.length >= limit) return;
      if (matchText(f.name, f.description, formatGraphqlTypeRef(f.type))) {
        hits.push({
          category,
          name: f.name,
          signature: `${f.name}(${f.args.map((a) => `${a.name}: ${formatGraphqlTypeRef(a.type)}`).join(', ')}): ${formatGraphqlTypeRef(f.type)}`,
          ...(f.description ? { description: f.description } : {}),
        });
      }
    }
  };

  pushRootFields('query', schema.queries);
  pushRootFields('mutation', schema.mutations);
  pushRootFields('subscription', schema.subscriptions);

  for (const t of schema.types) {
    if (hits.length >= limit) break;
    if (matchText(t.name, t.description)) {
      hits.push({
        category: 'type',
        name: t.name,
        kind: t.kind,
        signature: `${t.kind} ${t.name}`,
        ...(t.description ? { description: t.description } : {}),
      });
    }
    if (
      t.name !== schema.queryTypeName &&
      t.name !== schema.mutationTypeName &&
      t.name !== schema.subscriptionTypeName
    ) {
      for (const f of t.fields) {
        if (hits.length >= limit) break;
        if (matchText(f.name, f.description)) {
          hits.push({
            category: 'field',
            name: f.name,
            parentType: t.name,
            signature: `${t.name}.${f.name}: ${formatGraphqlTypeRef(f.type)}`,
            ...(f.description ? { description: f.description } : {}),
          });
        }
      }
    }
  }

  return hits;
}
