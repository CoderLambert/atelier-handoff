/**
 * @file 提供 API Studio 脱敏基础工具：Shell 转义、URL/请求头/键值行/断言与契约违规脱敏。
 * @implementation 复用 `redaction-primitives.ts` 敏感键判定与字符串脱敏能力，统一输出 `REDACTED_VALUE`。
 * @updated 2026-12-29T23:25:00-08:00
 */
import {
  REDACTED_VALUE,
  type AssertionResult,
  type KeyValueRow,
  type SchemaViolation,
} from '../types.js';
import {
  isSensitiveEnvKey,
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
} from '../redaction-primitives.js';

export {
  REDACTED_VALUE,
  isSensitiveEnvKey,
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
};

export function shellQuote(value: string): string {
  return `'${value.replace(/'/gu, `'\\''`)}'`;
}

export function isSensitiveBodyKey(key: string): boolean {
  return isSensitiveHeaderName(key) || isSensitiveQueryKey(key) || isSensitiveEnvKey(key);
}

export function redactKeyValuePairs(segment: string, useBodyKeyRules = false): string {
  const checkSensitive = useBodyKeyRules ? isSensitiveBodyKey : isSensitiveQueryKey;
  return segment
    .split('&')
    .map((part) => {
      const eq = part.indexOf('=');
      if (eq <= 0) return part;
      const k = part.slice(0, eq);
      const v = part.slice(eq + 1);
      if (/^\{\{[^{}]+\}\}$/.test(v.trim())) return part;
      let decodedKey = k;
      try {
        decodedKey = decodeURIComponent(k);
      } catch {
        /* keep raw key */
      }
      if (checkSensitive(decodedKey) || checkSensitive(k)) {
        return `${k}=${REDACTED_VALUE}`;
      }
      return part;
    })
    .join('&');
}

export function redactUrl(rawUrl: string, secretValues: readonly string[] = []): string {
  let result = redactSecretsInString(rawUrl, secretValues);
  try {
    const parsed = new URL(result);
    let mutated = false;
    for (const [k, v] of parsed.searchParams.entries()) {
      if (isSensitiveQueryKey(k) && !/^\{\{[^{}]+\}\}$/.test(v.trim())) {
        parsed.searchParams.set(k, REDACTED_VALUE);
        mutated = true;
      }
    }
    if (parsed.password) {
      parsed.password = REDACTED_VALUE;
      mutated = true;
    } else if (parsed.username && !/^\{\{[^{}]+\}\}$/.test(parsed.username)) {
      // Token-as-username Basic auth (e.g. https://sk-live-token@api.example.com)
      parsed.username = REDACTED_VALUE;
      mutated = true;
    }
    if (parsed.hash && parsed.hash.length > 1) {
      const rawHash = parsed.hash.slice(1);
      const safeHash = redactKeyValuePairs(rawHash);
      if (safeHash !== rawHash) {
        parsed.hash = `#${safeHash}`;
        mutated = true;
      }
    }
    if (mutated) {
      result = parsed.toString();
    }
  } catch {
    // Non-URL, relative URL, or template URL (e.g. {{baseUrl}}/v1?api_key=sk#token=abc)
    let fallback = result.replace(
      /(^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/|^\/\/)([^\/?#@]+)@/,
      (_m, scheme: string, userinfo: string) => {
        const colonIdx = userinfo.indexOf(':');
        if (colonIdx >= 0) {
          const user = userinfo.slice(0, colonIdx);
          return `${scheme}${user}:${REDACTED_VALUE}@`;
        }
        if (/^\{\{[^{}]+\}\}$/.test(userinfo.trim())) {
          return `${scheme}${userinfo}@`;
        }
        return `${scheme}${REDACTED_VALUE}@`;
      },
    );
    const hashIdx = fallback.indexOf('#');
    let hashPart = '';
    if (hashIdx >= 0) {
      hashPart = '#' + redactKeyValuePairs(fallback.slice(hashIdx + 1));
      fallback = fallback.slice(0, hashIdx);
    }
    const queryIdx = fallback.indexOf('?');
    if (queryIdx >= 0) {
      const queryPart = redactKeyValuePairs(fallback.slice(queryIdx + 1));
      fallback = `${fallback.slice(0, queryIdx)}?${queryPart}`;
    }
    result = `${fallback}${hashPart}`;
  }
  return result;
}

export function redactHeadersRecord(
  headers: Readonly<Record<string, string>>,
  secretValues: readonly string[] = [],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(headers)) {
    if (isSensitiveHeaderName(key)) {
      out[key] = REDACTED_VALUE;
    } else {
      out[key] = redactSecretsInString(val, secretValues);
    }
  }
  return out;
}

export function redactKeyValueRows(
  rows: readonly KeyValueRow[],
  mode: 'header' | 'query',
  secretValues: readonly string[] = [],
): KeyValueRow[] {
  return rows.map((row) => {
    const sensitive =
      mode === 'header' ? isSensitiveHeaderName(row.key) : isSensitiveQueryKey(row.key);
    return {
      ...row,
      value: sensitive ? REDACTED_VALUE : redactSecretsInString(row.value, secretValues),
    };
  });
}

export function redactAssertions(
  assertions: readonly AssertionResult[],
  secretValues: readonly string[] = [],
): AssertionResult[] {
  return assertions.map((a) => ({
    ...a,
    expected: redactSecretsInString(a.expected, secretValues),
    actual: redactSecretsInString(a.actual, secretValues),
    message: redactSecretsInString(a.message, secretValues),
  }));
}

export function redactSchemaViolations(
  violations: readonly SchemaViolation[],
  secretValues: readonly string[] = [],
): SchemaViolation[] {
  return violations.map((v) => ({
    ...v,
    expected: redactSecretsInString(v.expected, secretValues),
    actual: redactSecretsInString(v.actual, secretValues),
    message: redactSecretsInString(v.message, secretValues),
  }));
}
