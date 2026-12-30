/**
 * @file 提供 Mock Server 高级期望规则（条件匹配、自定义状态码/延迟/响应头）与 Faker 动态数据占位符展开纯函数。
 * @implementation 支持按 query / header / body 字段进行 equals / contains / exists 匹配，限制模拟延迟在 [0, 5000]ms，并展开 {{$uuid}} / {{$randomEmail}} / {{$randomName}} 等常用动态数据表达式。
 * @updated 2026-12-20T00:00:00-08:00
 */
import type { MockExpectationRule, MockMatchCondition } from './types.js';

export const MAX_MOCK_DELAY_MS = 5_000;

const FIRST_NAMES = [
  'Alex',
  'Jordan',
  'Taylor',
  'Morgan',
  'Casey',
  'Riley',
  'Quinn',
  'Avery',
  'Lin',
  'Wei',
];
const LAST_NAMES = [
  'Chen',
  'Patel',
  'Kim',
  'Garcia',
  'Miller',
  'Smith',
  'Wang',
  'Tanaka',
  'Silva',
  'Brown',
];
const CITIES = [
  'San Francisco',
  'Seattle',
  'New York',
  'Tokyo',
  'London',
  'Singapore',
  'Shanghai',
  'Berlin',
  'Austin',
  'Toronto',
];
const DOMAINS = ['example.com', 'acme.test', 'demo.invalid', 'sample.org'];

function pickOne<T>(arr: readonly T[]): T {
  const item = arr[Math.floor(Math.random() * arr.length)];
  if (item === undefined) {
    throw new Error('Cannot pick from an empty array.');
  }
  return item;
}

function makeUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/gu, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function clampMockDelayMs(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(MAX_MOCK_DELAY_MS, Math.trunc(raw));
}

export function expandMockFakerTokens(rawText: string): string {
  if (!rawText || !rawText.includes('{{$')) return rawText;
  return rawText.replace(/\{\{\s*(\$[a-zA-Z0-9_]+)\s*\}\}/gu, (full, token: string) => {
    switch (token) {
      case '$uuid':
      case '$guid':
        return makeUuidV4();
      case '$timestamp':
        return String(Math.floor(Date.now() / 1000));
      case '$isoTimestamp':
        return new Date().toISOString();
      case '$randomInt':
        return String(Math.floor(Math.random() * 10_000));
      case '$randomBoolean':
        return Math.random() >= 0.5 ? 'true' : 'false';
      case '$randomName':
        return `${pickOne(FIRST_NAMES)} ${pickOne(LAST_NAMES)}`;
      case '$randomEmail': {
        const first = pickOne(FIRST_NAMES).toLowerCase();
        const num = Math.floor(Math.random() * 900) + 100;
        return `${first}${num}@${pickOne(DOMAINS)}`;
      }
      case '$randomUrl':
        return `https://${pickOne(DOMAINS)}/items/${Math.floor(Math.random() * 9000) + 1000}`;
      case '$randomCity':
        return pickOne(CITIES);
      case '$randomPhone':
        return `+1-555-${String(Math.floor(Math.random() * 900) + 100)}-${String(Math.floor(Math.random() * 9000) + 1000)}`;
      default:
        return full;
    }
  });
}

function getNestedJsonValue(obj: unknown, dotPath: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  const parts = dotPath
    .split('.')
    .map((p) => p.trim())
    .filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (part === '__proto__' || part === 'constructor' || part === 'prototype') return undefined;
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export interface MockRequestContext {
  query: URLSearchParams;
  headers: Record<string, string | string[] | undefined>;
  parsedBody: unknown;
}

export function evaluateMockCondition(cond: MockMatchCondition, ctx: MockRequestContext): boolean {
  const key = cond.key.trim();
  if (!key) return true;

  let actual: string | undefined;
  let exists = false;

  if (cond.location === 'query') {
    exists = ctx.query.has(key);
    actual = exists ? (ctx.query.get(key) ?? '') : undefined;
  } else if (cond.location === 'header') {
    const lower = key.toLowerCase();
    const raw = ctx.headers[lower];
    if (raw !== undefined) {
      exists = true;
      actual = Array.isArray(raw) ? raw.join(', ') : String(raw);
    }
  } else if (cond.location === 'body') {
    const val = getNestedJsonValue(ctx.parsedBody, key);
    if (val !== undefined) {
      exists = true;
      actual = typeof val === 'string' ? val : JSON.stringify(val);
    }
  }

  if (cond.operator === 'exists') return exists;
  if (!exists || actual === undefined) return false;
  if (cond.operator === 'contains') {
    return actual.includes(cond.value);
  }
  // default: equals
  return actual === cond.value;
}

/**
 * Returns the first enabled MockExpectationRule whose conditions all match the incoming request.
 */
export function matchMockExpectationRule(
  rules: readonly MockExpectationRule[] | undefined,
  ctx: MockRequestContext,
): MockExpectationRule | null {
  if (!rules || rules.length === 0) return null;
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const conds = rule.conditions ?? [];
    if (conds.every((c) => evaluateMockCondition(c, ctx))) {
      return rule;
    }
  }
  return null;
}

/**
 * Strips CR/LF and invalid header characters before applying custom mock response headers.
 */
export function sanitizeMockHeaderPair(key: string, value: string): [string, string] | null {
  const cleanKey = key.trim();
  if (!cleanKey || !/^[a-zA-Z0-9-]+$/u.test(cleanKey)) return null;
  const cleanVal = value
    .replace(/[\r\n]/gu, ' ')
    .replace(/[^\x20-\x7E]/gu, '')
    .trim();
  return [cleanKey, cleanVal];
}
