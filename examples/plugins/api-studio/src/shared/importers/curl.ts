/**
 * @file 提供 cURL 命令词法解析器、JSON/YAML 结构化文档解析器与通用导入基础构造器。
 * @implementation 支持多行 cURL（-X/-H/-d/--data/--data-raw/-u/--compressed）及 JSON/YAML 双格式解析。
 * @updated 2026-12-26T19:35:00-08:00
 */
import { parse as parseYaml } from 'yaml';
import {
  HTTP_METHODS,
  createEmptyEndpoint,
  type ApiEndpoint,
  type AuthConfig,
  type BodyConfig,
  type HttpMethod,
  type KeyValueRow,
} from '../types.js';

export const METHOD_SET = new Set<string>(HTTP_METHODS);

export function normalizeMethod(raw: string | undefined, fallback: HttpMethod = 'GET'): HttpMethod {
  const upper = String(raw ?? '')
    .trim()
    .toUpperCase();
  return METHOD_SET.has(upper) ? (upper as HttpMethod) : fallback;
}

export function makeId(prefix: string, seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}-${(hash >>> 0).toString(36)}`;
}

export function kvRow(
  key: string,
  value: string,
  enabled = true,
  description?: string,
  required?: boolean,
): KeyValueRow {
  return {
    id: makeId('kv', `${key}:${value}:${Math.random()}`),
    key,
    value,
    enabled,
    ...(description ? { description } : {}),
    ...(required ? { required: true } : {}),
  };
}

/* ── 1. cURL Parser ── */

function tokenizeShellArgs(command: string): string[] {
  const normalized = command
    .replace(/\\\r?\n/gu, ' ')
    .replace(/\^\r?\n/gu, ' ')
    .trim();
  const tokens: string[] = [];
  let current = '';
  let quote: "'" | '"' | null = null;
  let hasToken = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === undefined) continue;
    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (quote === '"') {
      if (ch === '\\' && i + 1 < normalized.length) {
        const next = normalized[i + 1];
        if (next === '"' || next === '\\' || next === '$' || next === '`') {
          current += next;
          i += 1;
          continue;
        }
      }
      if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (ch === '\\' && i + 1 < normalized.length) {
      const next = normalized[i + 1];
      if (next !== undefined) {
        current += next;
        hasToken = true;
        i += 1;
        continue;
      }
    }
    if (/\s/u.test(ch)) {
      if (hasToken || current.length > 0) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }

  if (hasToken || current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

export function parseCurlCommand(rawCurl: string): ApiEndpoint {
  const tokens = tokenizeShellArgs(rawCurl);
  if (tokens.length === 0) {
    throw new Error('Empty cURL command.');
  }

  let idx = tokens[0]?.toLowerCase() === 'curl' ? 1 : 0;
  let method: HttpMethod | null = null;
  let url = '';
  let forceGet = false;
  const headers: KeyValueRow[] = [];
  const dataChunks: string[] = [];
  let auth: AuthConfig = { type: 'none' };

  while (idx < tokens.length) {
    const token = tokens[idx];
    if (token === undefined) {
      idx += 1;
      continue;
    }
    if (token === '-X' || token === '--request') {
      method = normalizeMethod(tokens[idx + 1], 'GET');
      idx += 2;
      continue;
    }
    if (token === '-H' || token === '--header') {
      const headerStr = tokens[idx + 1] ?? '';
      const sep = headerStr.indexOf(':');
      if (sep > 0) {
        const key = headerStr.slice(0, sep).trim();
        const val = headerStr.slice(sep + 1).trim();
        if (key.toLowerCase() === 'authorization' && val.toLowerCase().startsWith('bearer ')) {
          auth = { type: 'bearer', token: val.slice(7).trim() };
        } else {
          headers.push(kvRow(key, val));
        }
      }
      idx += 2;
      continue;
    }
    if (
      token === '-d' ||
      token === '--data' ||
      token === '--data-raw' ||
      token === '--data-binary' ||
      token === '--data-urlencode'
    ) {
      dataChunks.push(tokens[idx + 1] ?? '');
      idx += 2;
      continue;
    }
    if (token === '-u' || token === '--user') {
      const pair = tokens[idx + 1] ?? '';
      const colon = pair.indexOf(':');
      auth =
        colon >= 0
          ? { type: 'basic', username: pair.slice(0, colon), password: pair.slice(colon + 1) }
          : { type: 'basic', username: pair, password: '' };
      idx += 2;
      continue;
    }
    if (token === '-G' || token === '--get') {
      forceGet = true;
      idx += 1;
      continue;
    }
    if (token === '--url') {
      url = tokens[idx + 1] ?? '';
      idx += 2;
      continue;
    }
    if (
      token === '--compressed' ||
      token === '-k' ||
      token === '--insecure' ||
      token === '-L' ||
      token === '--location' ||
      token === '-s' ||
      token === '--silent' ||
      token === '-v' ||
      token === '--verbose' ||
      token === '-i' ||
      token === '--include'
    ) {
      idx += 1;
      continue;
    }
    if (token.startsWith('-')) {
      // Skip unknown option and its likely value if next token doesn't look like URL or option
      const next = tokens[idx + 1];
      if (next && !next.startsWith('-') && !/^https?:\/\//iu.test(next)) {
        idx += 2;
      } else {
        idx += 1;
      }
      continue;
    }
    if (!url) {
      url = token;
    }
    idx += 1;
  }

  if (!url) {
    throw new Error('Could not find target URL in cURL command.');
  }

  const params: KeyValueRow[] = [];
  let cleanUrl = url;
  try {
    const parsed = new URL(url);
    for (const [k, v] of parsed.searchParams.entries()) {
      params.push(kvRow(k, v));
    }
    parsed.search = '';
    cleanUrl = parsed.toString();
  } catch {
    /* Keep template URL as-is. */
  }

  let body: BodyConfig = { mode: 'none', content: '' };
  if (dataChunks.length > 0 && !forceGet) {
    const combined = dataChunks.join('&');
    const ctHeader =
      headers.find((h) => h.key.toLowerCase() === 'content-type')?.value.toLowerCase() ?? '';
    if (ctHeader.includes('x-www-form-urlencoded')) {
      const formRows: KeyValueRow[] = [];
      for (const pair of combined.split('&')) {
        if (!pair) continue;
        const eq = pair.indexOf('=');
        const k = eq >= 0 ? decodeURIComponent(pair.slice(0, eq)) : decodeURIComponent(pair);
        const v = eq >= 0 ? decodeURIComponent(pair.slice(eq + 1)) : '';
        formRows.push(kvRow(k, v));
      }
      body = { mode: 'form-urlencoded', content: '', formRows };
    } else {
      let isJson = ctHeader.includes('json');
      if (!isJson) {
        const trimmed = combined.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          try {
            JSON.parse(trimmed);
            isJson = true;
          } catch {
            isJson = false;
          }
        }
      }
      body = {
        mode: isJson ? 'json' : 'text',
        content: combined,
      };
    }
  } else if (dataChunks.length > 0 && forceGet) {
    for (const chunk of dataChunks) {
      for (const pair of chunk.split('&')) {
        if (!pair) continue;
        const eq = pair.indexOf('=');
        params.push(kvRow(eq >= 0 ? pair.slice(0, eq) : pair, eq >= 0 ? pair.slice(eq + 1) : ''));
      }
    }
  }

  const finalMethod: HttpMethod = forceGet
    ? 'GET'
    : (method ?? (dataChunks.length > 0 ? 'POST' : 'GET'));

  let name = `${finalMethod} ${cleanUrl}`;
  try {
    const u = new URL(cleanUrl);
    name = `${finalMethod} ${u.pathname || '/'}`;
  } catch {
    /* keep */
  }

  return createEmptyEndpoint({
    name,
    method: finalMethod,
    url: cleanUrl,
    params,
    headers,
    auth,
    body,
    source: { kind: 'curl', origin: 'curl' },
  });
}

/* ── 2. Structured Document Parser (JSON / YAML) ── */

export function parseStructuredDocument(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Empty import content.');
  }
  let parsed: unknown;
  try {
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      parsed = JSON.parse(trimmed);
    } else {
      parsed = parseYaml(trimmed);
    }
  } catch {
    // Fallback to YAML parser for JSON-with-comments or vice versa
    parsed = parseYaml(trimmed);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Imported document must be a JSON or YAML object.');
  }
  return parsed as Record<string, unknown>;
}

/* ── 3. OpenAPI 3.0 / Swagger 2.0 Importer ── */
