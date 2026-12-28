/**
 * @file GraphQL 请求体构造、变量 JSON 校验与敏感凭据脱敏纯函数。
 * @implementation 支持 {{var}} 模板替换、严格对象变量校验及双重敏感字段脱敏。
 * @updated 2026-12-28T12:41:00-08:00
 */
import {
  isSensitiveEnvKey,
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
} from '../redaction-primitives.js';
import { REDACTED_VALUE, type GraphqlBodyConfig } from '../types.js';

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

const RAW_JSON_SENSITIVE_PAIR_RE = /("(?:[^"\\]*(?:\\.[^"\\]*)*)"\s*:\s*")((?:[^"\\]|\\.)*)("|$)/gu;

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
