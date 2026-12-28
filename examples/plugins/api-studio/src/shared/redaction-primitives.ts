/**
 * @file 提供 API Studio 基础敏感键名判定与字符串凭据脱敏纯函数。
 * @implementation 独立为无循环依赖的叶模块，供 shared/redaction.ts 与 shared/graphql/payload.ts 共同复用。
 * @updated 2026-12-28T12:41:00-08:00
 */
import { REDACTED_VALUE } from './types.js';

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'x-access-token',
  'x-apifox-token',
]);

const SENSITIVE_QUERY_KEYS = new Set([
  'api_key',
  'apikey',
  'token',
  'access_token',
  'secret',
  'password',
  'passwd',
  'auth',
  'key',
]);

const SENSITIVE_ENV_KEY_RE =
  /(?:^|[_-])(token|secret|password|passwd|pwd|api[_-]?key|private[_-]?key|access[_-]?key|credential|auth|bearer|cookie|jwt|signing[_-]?key)(?:$|[_-])/i;

export function isSensitiveHeaderName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  if (SENSITIVE_HEADER_NAMES.has(lower)) return true;
  return lower.includes('token') || lower.includes('secret') || lower.includes('api-key');
}

export function isSensitiveQueryKey(name: string): boolean {
  return SENSITIVE_QUERY_KEYS.has(name.trim().toLowerCase());
}

export function isSensitiveEnvKey(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  const normalized = trimmed.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
  return isSensitiveQueryKey(trimmed) || SENSITIVE_ENV_KEY_RE.test(normalized);
}

export function redactSecretsInString(text: string, secretValues: readonly string[]): string {
  let clean = text;
  const sorted = [...secretValues]
    .map((v) => v.trim())
    .filter((v) => v.length >= 4)
    .sort((a, b) => b.length - a.length);
  for (const secret of sorted) {
    clean = clean.split(secret).join(REDACTED_VALUE);
  }
  return clean;
}
