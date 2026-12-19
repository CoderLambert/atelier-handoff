/**
 * @file 提供 GraphQL 请求体构造、变量 JSON 校验、Introspection Schema 解析、查询/变量代码生成与敏感凭据脱敏纯函数。
 * @implementation 支持 {{var}} 模板替换、严格的 JSON 对象变量校验、标准 Introspection Schema 有界解析（防循环引用与超大 Schema 溢出）、一键生成带变量模板的 Query/Mutation/Subscription、字段片段与检索，以及双重敏感字段脱敏。
 * @updated 2026-12-19T04:12:00-08:00
 */
import {
  isSensitiveEnvKey,
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
} from './redaction.js';
import { REDACTED_VALUE, type GraphqlBodyConfig } from './types.js';

export const GRAPHQL_INTROSPECTION_QUERY = `query IntrospectionQuery {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      kind
      name
      description
      fields(includeDeprecated: true) {
        name
        description
        isDeprecated
        deprecationReason
        args {
          name
          description
          type { ...TypeRef }
          defaultValue
        }
        type { ...TypeRef }
      }
      inputFields {
        name
        description
        type { ...TypeRef }
        defaultValue
      }
      interfaces { ...TypeRef }
      enumValues(includeDeprecated: true) {
        name
        description
        isDeprecated
        deprecationReason
      }
      possibleTypes { ...TypeRef }
    }
  }
}

fragment TypeRef on __Type {
  kind
  name
  ofType {
    kind
    name
    ofType {
      kind
      name
      ofType {
        kind
        name
        ofType {
          kind
          name
          ofType {
            kind
            name
            ofType {
              kind
              name
              ofType {
                kind
                name
              }
            }
          }
        }
      }
    }
  }
}`;

export type GraphqlPayloadBuildResult =
  | { ok: true; json: string; payload: Record<string, unknown> }
  | { ok: false; error: string };

/* ── Secret Redaction & Payload Building ── */

function isTemplatePlaceholder(value: string): boolean {
  return /^\s*\{\{[^{}]+\}\}\s*$/u.test(value);
}

function isSensitiveGraphqlKey(key: string): boolean {
  return isSensitiveEnvKey(key) || isSensitiveQueryKey(key) || isSensitiveHeaderName(key);
}

function redactJsonValueRecursive(
  value: unknown,
  secretValues: readonly string[],
  depth = 0,
): unknown {
  if (depth > 12) return value;
  if (typeof value === 'string') {
    return redactSecretsInString(value, secretValues);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactJsonValueRecursive(item, secretValues, depth + 1));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveGraphqlKey(k)) {
        if (typeof v === 'string' && isTemplatePlaceholder(v)) {
          out[k] = v;
        } else if (v !== null && v !== undefined && v !== '') {
          out[k] = REDACTED_VALUE;
        } else {
          out[k] = v;
        }
      } else {
        out[k] = redactJsonValueRecursive(v, secretValues, depth + 1);
      }
    }
    return out;
  }
  return value;
}

const RAW_JSON_SENSITIVE_PAIR_RE =
  /("(?:[^"\\]*(?:\\.[^"\\]*)*)"\s*:\s*")((?:[^"\\]|\\.)*)("|$)/gu;

function collectJsonSecretsRecursive(value: unknown, out: string[], depth = 0): void {
  if (depth > 12 || !value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectJsonSecretsRecursive(item, out, depth + 1);
    return;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveGraphqlKey(k) && typeof v === 'string') {
      const t = v.trim();
      if (t && !isTemplatePlaceholder(t)) out.push(t);
    } else if (v && typeof v === 'object') {
      collectJsonSecretsRecursive(v, out, depth + 1);
    }
  }
}

export function extractGraphqlVariableSecrets(rawVariables?: string): string[] {
  if (!rawVariables || !rawVariables.trim()) return [];
  const out: string[] = [];
  try {
    const parsed = JSON.parse(rawVariables) as unknown;
    collectJsonSecretsRecursive(parsed, out);
    return out;
  } catch {
    for (const m of rawVariables.matchAll(RAW_JSON_SENSITIVE_PAIR_RE)) {
      const prefix = m[1] ?? '';
      const val = (m[2] ?? '').trim();
      const keyMatch = /^"([^"]+)"/u.exec(prefix);
      const key = keyMatch?.[1] ?? '';
      if (key && isSensitiveGraphqlKey(key) && val && !isTemplatePlaceholder(val)) {
        out.push(val);
      }
    }
    return out;
  }
}

export function redactGraphqlVariablesString(
  rawVariables: string,
  secretValues: readonly string[] = [],
): string {
  const trimmed = rawVariables.trim();
  if (!trimmed) return '';

  const preRedacted = redactSecretsInString(rawVariables, secretValues);
  try {
    const parsed = JSON.parse(preRedacted) as unknown;
    const redactedObj = redactJsonValueRecursive(parsed, secretValues);
    return JSON.stringify(redactedObj, null, 2);
  } catch {
    // Fallback regex redaction for partially typed / malformed JSON variables
    return preRedacted.replace(
      RAW_JSON_SENSITIVE_PAIR_RE,
      (full, prefix: string, val: string, suffix: string) => {
        const keyMatch = /^"([^"]+)"/u.exec(prefix);
        const key = keyMatch?.[1] ?? '';
        if (!key || !isSensitiveGraphqlKey(key)) return full;
        if (!val || isTemplatePlaceholder(val)) return full;
        return `${prefix}${REDACTED_VALUE}${suffix}`;
      },
    );
  }
}

export function redactGraphqlBodyConfig(
  config: GraphqlBodyConfig | undefined,
  secretValues: readonly string[] = [],
): GraphqlBodyConfig {
  const query = redactSecretsInString(config?.query ?? '', secretValues);
  const variables = config?.variables
    ? redactGraphqlVariablesString(config.variables, secretValues)
    : '';
  const operationName = config?.operationName
    ? redactSecretsInString(config.operationName, secretValues)
    : undefined;
  return {
    query,
    ...(variables ? { variables } : {}),
    ...(operationName ? { operationName } : {}),
  };
}

export function buildGraphqlRequestPayload(
  config: GraphqlBodyConfig | undefined,
  fallbackContent = '',
  resolve?: (input: string) => string,
): GraphqlPayloadBuildResult {
  const apply = (val: string): string => (resolve ? resolve(val) : val);
  const rawQuery = config?.query ?? fallbackContent ?? '';
  const query = apply(rawQuery);
  const rawOpName = config?.operationName?.trim() ?? '';
  const operationName = rawOpName ? apply(rawOpName).trim() : '';
  const rawVars = config?.variables ?? '';
  const resolvedVars = rawVars.trim() ? apply(rawVars).trim() : '';

  let parsedVariables: Record<string, unknown> | undefined;
  if (resolvedVars) {
    try {
      const parsed = JSON.parse(resolvedVars) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
          ok: false,
          error: 'GraphQL variables must be a JSON object (e.g. {"id": "123"}).',
        };
      }
      parsedVariables = parsed as Record<string, unknown>;
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        error: `Invalid GraphQL variables JSON: ${detail}`,
      };
    }
  }

  const payload: Record<string, unknown> = { query };
  if (parsedVariables !== undefined) {
    payload.variables = parsedVariables;
  }
  if (operationName) {
    payload.operationName = operationName;
  }

  return {
    ok: true,
    payload,
    json: JSON.stringify(payload),
  };
}

export function buildRedactedGraphqlPayload(
  config: GraphqlBodyConfig | undefined,
  fallbackContent = '',
  secretValues: readonly string[] = [],
): string {
  const safeQuery = redactSecretsInString(config?.query ?? fallbackContent ?? '', secretValues);
  const safeOpName = config?.operationName
    ? redactSecretsInString(config.operationName.trim(), secretValues)
    : '';
  const safeVarsRaw = config?.variables
    ? redactGraphqlVariablesString(config.variables, secretValues)
    : '';

  const payload: Record<string, unknown> = { query: safeQuery };
  if (safeVarsRaw.trim()) {
    try {
      const parsed = JSON.parse(safeVarsRaw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload.variables = parsed;
      } else {
        payload.variables = safeVarsRaw;
      }
    } catch {
      payload.variables = safeVarsRaw;
    }
  }
  if (safeOpName) {
    payload.operationName = safeOpName;
  }

  return JSON.stringify(payload);
}

/* ── GraphQL Introspection Schema Parser & Explorer Model ── */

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
const MAX_GENERATED_NODES = 80;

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
  const description = typeof obj.description === 'string' && obj.description.trim()
    ? obj.description.trim()
    : undefined;
  const defaultValue =
    typeof obj.defaultValue === 'string' ? obj.defaultValue : obj.defaultValue === null ? null : undefined;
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
  const description = typeof obj.description === 'string' && obj.description.trim()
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
  const data = rec.data && typeof rec.data === 'object' ? (rec.data as Record<string, unknown>) : rec;
  const schema = data.__schema;
  return Boolean(schema && typeof schema === 'object' && Array.isArray((schema as Record<string, unknown>).types));
}

export function getSchemaType(
  schema: GraphqlSchemaModel | null | undefined,
  name: string | null | undefined,
): GraphqlSchemaType | undefined {
  if (!schema || !name) return undefined;
  return Object.prototype.hasOwnProperty.call(schema.typeMap, name) ? schema.typeMap[name] : undefined;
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
    record.data && typeof record.data === 'object' ? (record.data as Record<string, unknown>) : record;
  const rawSchema = dataObj.__schema;

  if (!rawSchema || typeof rawSchema !== 'object') {
    if (Array.isArray(record.errors) && record.errors.length > 0) {
      const firstErr = record.errors[0] as Record<string, unknown> | undefined;
      const msg = typeof firstErr?.message === 'string' ? firstErr.message : 'Introspection query returned errors.';
      return { ok: false, error: `GraphQL introspection error: ${msg}` };
    }
    return {
      ok: false,
      error: 'Response does not contain a GraphQL "__schema" object (introspection may be disabled on this endpoint).',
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
  const typeMap: Record<string, GraphqlSchemaType> = Object.create(null) as Record<string, GraphqlSchemaType>;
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
      typeof obj.description === 'string' && obj.description.trim() ? obj.description.trim() : undefined;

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
        typeof eObj.description === 'string' && eObj.description.trim() ? eObj.description.trim() : undefined;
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

  const queries = queryTypeName && Object.prototype.hasOwnProperty.call(typeMap, queryTypeName) ? [...(typeMap[queryTypeName]?.fields ?? [])] : [];
  const mutations = mutationTypeName && Object.prototype.hasOwnProperty.call(typeMap, mutationTypeName) ? [...(typeMap[mutationTypeName]?.fields ?? [])] : [];
  const subscriptions = subscriptionTypeName && Object.prototype.hasOwnProperty.call(typeMap, subscriptionTypeName) ? [...(typeMap[subscriptionTypeName]?.fields ?? [])] : [];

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
    const inner = ref.ofType ? buildSampleValueForTypeRef(schema, ref.ofType, visitedInputs, depth + 1) : '';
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
    field.args.length > 0
      ? `(${field.args.map((a) => `${a.name}: $${a.name}`).join(', ')})`
      : '';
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
