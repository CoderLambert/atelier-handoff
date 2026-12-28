/**
 * @file GraphQL Introspection Schema 模型类型与有界解析纯函数。
 * @implementation 对类型数、字段数、参数数与嵌套深度设置硬上限，防止超大或循环 Schema 溢出。
 * @updated 2026-12-26T19:35:00-08:00
 */

export type GraphqlTypeKind =
  | 'SCALAR'
  | 'OBJECT'
  | 'INTERFACE'
  | 'UNION'
  | 'ENUM'
  | 'INPUT_OBJECT'
  | 'LIST'
  | 'NON_NULL';

export interface GraphqlTypeRef {
  kind: GraphqlTypeKind;
  name: string | null;
  ofType?: GraphqlTypeRef | null;
}

export interface GraphqlInputValue {
  name: string;
  description?: string;
  type: GraphqlTypeRef;
  defaultValue?: string | null;
}

export interface GraphqlEnumValue {
  name: string;
  description?: string;
  isDeprecated?: boolean;
  deprecationReason?: string;
}

export interface GraphqlSchemaField {
  name: string;
  description?: string;
  isDeprecated?: boolean;
  deprecationReason?: string;
  args: GraphqlInputValue[];
  type: GraphqlTypeRef;
}

export interface GraphqlSchemaType {
  kind: Exclude<GraphqlTypeKind, 'LIST' | 'NON_NULL'>;
  name: string;
  description?: string;
  fields: GraphqlSchemaField[];
  inputFields: GraphqlInputValue[];
  enumValues: GraphqlEnumValue[];
  interfaces: string[];
  possibleTypes: string[];
}

export interface GraphqlSchemaStats {
  totalTypes: number;
  queries: number;
  mutations: number;
  subscriptions: number;
  objects: number;
  inputs: number;
  enums: number;
  interfaces: number;
  unions: number;
  scalars: number;
}

export interface GraphqlSchemaModel {
  queryTypeName: string | null;
  mutationTypeName: string | null;
  subscriptionTypeName: string | null;
  queries: GraphqlSchemaField[];
  mutations: GraphqlSchemaField[];
  subscriptions: GraphqlSchemaField[];
  types: GraphqlSchemaType[];
  typeMap: Record<string, GraphqlSchemaType>;
  stats: GraphqlSchemaStats;
  truncated?: boolean;
}

export type GraphqlSchemaParseResult =
  | { ok: true; schema: GraphqlSchemaModel }
  | { ok: false; error: string };

export interface GraphqlGeneratedOperation {
  operationName: string;
  query: string;
  variables: string;
}

export interface GraphqlSchemaSearchHit {
  category: 'query' | 'mutation' | 'subscription' | 'type' | 'field';
  name: string;
  parentType?: string;
  signature: string;
  description?: string;
  kind?: string;
}

const MAX_SCHEMA_TYPES = 2000;
const MAX_FIELDS_PER_TYPE = 500;
const MAX_ARGS_PER_FIELD = 100;
const MAX_TYPE_REF_DEPTH = 8;

const VALID_NAMED_KINDS = new Set<Exclude<GraphqlTypeKind, 'LIST' | 'NON_NULL'>>([
  'SCALAR',
  'OBJECT',
  'INTERFACE',
  'UNION',
  'ENUM',
  'INPUT_OBJECT',
]);

const VALID_ALL_KINDS = new Set<GraphqlTypeKind>([
  'SCALAR',
  'OBJECT',
  'INTERFACE',
  'UNION',
  'ENUM',
  'INPUT_OBJECT',
  'LIST',
  'NON_NULL',
]);

function normalizeTypeRef(raw: unknown, depth = 0): GraphqlTypeRef | null {
  if (depth >= MAX_TYPE_REF_DEPTH || !raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawKind = typeof obj.kind === 'string' ? obj.kind : '';
  if (!VALID_ALL_KINDS.has(rawKind as GraphqlTypeKind)) return null;
  const kind = rawKind as GraphqlTypeKind;
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : null;
  const ofType = obj.ofType ? normalizeTypeRef(obj.ofType, depth + 1) : null;
  if ((kind === 'LIST' || kind === 'NON_NULL') && !ofType) {
    return { kind: 'SCALAR', name: 'Unknown' };
  }
  return { kind, name, ...(ofType ? { ofType } : {}) };
}

function normalizeInputValue(raw: unknown): GraphqlInputValue | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) return null;
  const type = normalizeTypeRef(obj.type);
  if (!type) return null;
  const description =
    typeof obj.description === 'string' && obj.description.trim()
      ? obj.description.trim()
      : undefined;
  const defaultValue =
    typeof obj.defaultValue === 'string'
      ? obj.defaultValue
      : obj.defaultValue === null
        ? null
        : undefined;
  return {
    name,
    type,
    ...(description ? { description } : {}),
    ...(defaultValue !== undefined ? { defaultValue } : {}),
  };
}

function normalizeField(raw: unknown): GraphqlSchemaField | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) return null;
  const type = normalizeTypeRef(obj.type);
  if (!type) return null;
  const rawArgs = Array.isArray(obj.args) ? obj.args.slice(0, MAX_ARGS_PER_FIELD) : [];
  const args: GraphqlInputValue[] = [];
  for (const a of rawArgs) {
    const parsed = normalizeInputValue(a);
    if (parsed) args.push(parsed);
  }
  const description =
    typeof obj.description === 'string' && obj.description.trim()
      ? obj.description.trim()
      : undefined;
  const isDeprecated = Boolean(obj.isDeprecated);
  const deprecationReason =
    isDeprecated && typeof obj.deprecationReason === 'string' && obj.deprecationReason.trim()
      ? obj.deprecationReason.trim()
      : undefined;
  return {
    name,
    type,
    args,
    ...(description ? { description } : {}),
    ...(isDeprecated ? { isDeprecated: true } : {}),
    ...(deprecationReason ? { deprecationReason } : {}),
  };
}

export function formatGraphqlTypeRef(ref: GraphqlTypeRef | null | undefined, depth = 0): string {
  if (!ref || depth >= MAX_TYPE_REF_DEPTH) return 'Unknown';
  if (ref.kind === 'NON_NULL') {
    return `${formatGraphqlTypeRef(ref.ofType, depth + 1)}!`;
  }
  if (ref.kind === 'LIST') {
    return `[${formatGraphqlTypeRef(ref.ofType, depth + 1)}]`;
  }
  return ref.name ?? 'Unknown';
}

export function unwrapGraphqlTypeRef(
  ref: GraphqlTypeRef | null | undefined,
  depth = 0,
): { name: string; kind: GraphqlTypeKind; isList: boolean; isNonNull: boolean } {
  if (!ref || depth >= MAX_TYPE_REF_DEPTH) {
    return { name: 'Unknown', kind: 'SCALAR', isList: false, isNonNull: false };
  }
  if (ref.kind === 'NON_NULL') {
    const inner = unwrapGraphqlTypeRef(ref.ofType, depth + 1);
    return { ...inner, isNonNull: depth === 0 ? true : inner.isNonNull };
  }
  if (ref.kind === 'LIST') {
    const inner = unwrapGraphqlTypeRef(ref.ofType, depth + 1);
    return { ...inner, isList: true };
  }
  return {
    name: ref.name ?? 'Unknown',
    kind: ref.kind,
    isList: false,
    isNonNull: false,
  };
}

export function hasGraphqlIntrospectionSchema(raw: unknown): boolean {
  if (!raw) return false;
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > 8_000_000 ||
      !trimmed.startsWith('{') ||
      !trimmed.includes('"__schema"') ||
      !trimmed.includes('"types"')
    ) {
      return false;
    }
    try {
      obj = JSON.parse(trimmed) as unknown;
    } catch {
      return false;
    }
  }
  if (!obj || typeof obj !== 'object') return false;
  const rec = obj as Record<string, unknown>;
  const data =
    rec.data && typeof rec.data === 'object' ? (rec.data as Record<string, unknown>) : rec;
  const schema = data.__schema;
  return Boolean(
    schema &&
    typeof schema === 'object' &&
    Array.isArray((schema as Record<string, unknown>).types),
  );
}

export function getSchemaType(
  schema: GraphqlSchemaModel | null | undefined,
  name: string | null | undefined,
): GraphqlSchemaType | undefined {
  if (!schema || !name) return undefined;
  return Object.prototype.hasOwnProperty.call(schema.typeMap, name)
    ? schema.typeMap[name]
    : undefined;
}

export function parseGraphqlIntrospection(input: unknown): GraphqlSchemaParseResult {
  let root: unknown = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) {
      return { ok: false, error: 'Empty GraphQL introspection response.' };
    }
    try {
      root = JSON.parse(trimmed) as unknown;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `Invalid introspection JSON: ${msg}` };
    }
  }

  if (!root || typeof root !== 'object') {
    return { ok: false, error: 'Introspection payload must be a JSON object.' };
  }

  const record = root as Record<string, unknown>;
  const dataObj =
    record.data && typeof record.data === 'object'
      ? (record.data as Record<string, unknown>)
      : record;
  const rawSchema = dataObj.__schema;

  if (!rawSchema || typeof rawSchema !== 'object') {
    if (Array.isArray(record.errors) && record.errors.length > 0) {
      const firstErr = record.errors[0] as Record<string, unknown> | undefined;
      const msg =
        typeof firstErr?.message === 'string'
          ? firstErr.message
          : 'Introspection query returned errors.';
      return { ok: false, error: `GraphQL introspection error: ${msg}` };
    }
    return {
      ok: false,
      error:
        'Response does not contain a GraphQL "__schema" object (introspection may be disabled on this endpoint).',
    };
  }

  const schemaObj = rawSchema as Record<string, unknown>;
  if (!Array.isArray(schemaObj.types)) {
    return { ok: false, error: 'Invalid GraphQL "__schema": missing "types" array.' };
  }

  const extractNamed = (val: unknown): string | null => {
    if (!val || typeof val !== 'object') return null;
    const n = (val as Record<string, unknown>).name;
    return typeof n === 'string' && n.trim() ? n.trim() : null;
  };

  const queryTypeName = extractNamed(schemaObj.queryType);
  const mutationTypeName = extractNamed(schemaObj.mutationType);
  const subscriptionTypeName = extractNamed(schemaObj.subscriptionType);

  let truncated = schemaObj.types.length > MAX_SCHEMA_TYPES;
  const rawTypes = schemaObj.types.slice(0, MAX_SCHEMA_TYPES);
  const typeMap: Record<string, GraphqlSchemaType> = Object.create(null) as Record<
    string,
    GraphqlSchemaType
  >;
  const userTypes: GraphqlSchemaType[] = [];

  for (const rt of rawTypes) {
    if (!rt || typeof rt !== 'object') continue;
    const obj = rt as Record<string, unknown>;
    const rawKind = typeof obj.kind === 'string' ? obj.kind : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (
      !name ||
      name === '__proto__' ||
      name === 'constructor' ||
      name === 'prototype' ||
      !VALID_NAMED_KINDS.has(rawKind as Exclude<GraphqlTypeKind, 'LIST' | 'NON_NULL'>)
    ) {
      continue;
    }
    const kind = rawKind as Exclude<GraphqlTypeKind, 'LIST' | 'NON_NULL'>;
    const description =
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim()
        : undefined;

    const rawFields = Array.isArray(obj.fields) ? obj.fields : [];
    if (rawFields.length > MAX_FIELDS_PER_TYPE) truncated = true;
    const fields: GraphqlSchemaField[] = [];
    for (const f of rawFields.slice(0, MAX_FIELDS_PER_TYPE)) {
      const parsed = normalizeField(f);
      if (parsed) fields.push(parsed);
    }

    const rawInputFields = Array.isArray(obj.inputFields) ? obj.inputFields : [];
    if (rawInputFields.length > MAX_FIELDS_PER_TYPE) truncated = true;
    const inputFields: GraphqlInputValue[] = [];
    for (const f of rawInputFields.slice(0, MAX_FIELDS_PER_TYPE)) {
      const parsed = normalizeInputValue(f);
      if (parsed) inputFields.push(parsed);
    }

    const rawEnumValues = Array.isArray(obj.enumValues) ? obj.enumValues : [];
    const enumValues: GraphqlEnumValue[] = [];
    for (const ev of rawEnumValues.slice(0, MAX_FIELDS_PER_TYPE)) {
      if (!ev || typeof ev !== 'object') continue;
      const eObj = ev as Record<string, unknown>;
      const eName = typeof eObj.name === 'string' ? eObj.name.trim() : '';
      if (!eName) continue;
      const eDesc =
        typeof eObj.description === 'string' && eObj.description.trim()
          ? eObj.description.trim()
          : undefined;
      const eDep = Boolean(eObj.isDeprecated);
      const eReason =
        eDep && typeof eObj.deprecationReason === 'string' && eObj.deprecationReason.trim()
          ? eObj.deprecationReason.trim()
          : undefined;
      enumValues.push({
        name: eName,
        ...(eDesc ? { description: eDesc } : {}),
        ...(eDep ? { isDeprecated: true } : {}),
        ...(eReason ? { deprecationReason: eReason } : {}),
      });
    }

    const collectNamedRefs = (arr: unknown): string[] => {
      if (!Array.isArray(arr)) return [];
      const names: string[] = [];
      for (const item of arr.slice(0, MAX_ARGS_PER_FIELD)) {
        const n = extractNamed(item);
        if (n) names.push(n);
      }
      return names;
    };

    const parsedType: GraphqlSchemaType = {
      kind,
      name,
      ...(description ? { description } : {}),
      fields,
      inputFields,
      enumValues,
      interfaces: collectNamedRefs(obj.interfaces),
      possibleTypes: collectNamedRefs(obj.possibleTypes),
    };

    typeMap[name] = parsedType;
    if (!name.startsWith('__')) {
      userTypes.push(parsedType);
    }
  }

  userTypes.sort((a, b) => a.name.localeCompare(b.name));

  const queries =
    queryTypeName && Object.prototype.hasOwnProperty.call(typeMap, queryTypeName)
      ? [...(typeMap[queryTypeName]?.fields ?? [])]
      : [];
  const mutations =
    mutationTypeName && Object.prototype.hasOwnProperty.call(typeMap, mutationTypeName)
      ? [...(typeMap[mutationTypeName]?.fields ?? [])]
      : [];
  const subscriptions =
    subscriptionTypeName && Object.prototype.hasOwnProperty.call(typeMap, subscriptionTypeName)
      ? [...(typeMap[subscriptionTypeName]?.fields ?? [])]
      : [];

  const stats: GraphqlSchemaStats = {
    totalTypes: userTypes.length,
    queries: queries.length,
    mutations: mutations.length,
    subscriptions: subscriptions.length,
    objects: userTypes.filter((t) => t.kind === 'OBJECT').length,
    inputs: userTypes.filter((t) => t.kind === 'INPUT_OBJECT').length,
    enums: userTypes.filter((t) => t.kind === 'ENUM').length,
    interfaces: userTypes.filter((t) => t.kind === 'INTERFACE').length,
    unions: userTypes.filter((t) => t.kind === 'UNION').length,
    scalars: userTypes.filter((t) => t.kind === 'SCALAR').length,
  };

  return {
    ok: true,
    schema: {
      queryTypeName,
      mutationTypeName,
      subscriptionTypeName,
      queries,
      mutations,
      subscriptions,
      types: userTypes,
      typeMap,
      stats,
      ...(truncated ? { truncated: true } : {}),
    },
  };
}

/* ── Query & Variables Generation ── */
