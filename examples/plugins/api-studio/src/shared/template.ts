/**
 * @file 提供 {{var}} 模板变量替换、内置动态变量（$timestamp/$uuid）与防循环引用保护。
 * @implementation 支持递归深度限制（默认 5 层）与环路检测，同时提供前端芯片高亮与脱敏预览所需的 token 解析工具。
 * @updated 2026-12-19T07:22:00-08:00
 */

import {
  PARAM_VALUE_TYPES,
  type EndpointParameterDoc,
  type KeyValueRow,
  type ParamValueType,
} from './types.js';

const VAR_PATTERN = /\{\{\s*([a-zA-Z0-9_$.-]+)\s*\}\}/gu;
export const MAX_TEMPLATE_DEPTH = 5;

export interface TemplateContext {
  variables: Readonly<Record<string, string>>;
  secretKeys?: ReadonlySet<string>;
  nowMs?: () => number;
  uuid?: () => string;
}

export interface TemplateToken {
  raw: string;
  name: string;
  isBuiltin: boolean;
  isSecret: boolean;
  resolved: boolean;
  preview: string;
}

function defaultUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/gu, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function resolveBuiltin(name: string, ctx: TemplateContext): string | null {
  const now = ctx.nowMs ? ctx.nowMs() : Date.now();
  switch (name) {
    case '$timestamp':
      return String(Math.floor(now / 1000));
    case '$timestampMs':
      return String(now);
    case '$isoTimestamp':
      return new Date(now).toISOString();
    case '$uuid':
    case '$guid':
      return ctx.uuid ? ctx.uuid() : defaultUuid();
    case '$randomInt':
      return String(Math.floor(Math.random() * 10000));
    default:
      return null;
  }
}

export function resolveTemplateString(
  input: string,
  ctx: TemplateContext,
  maxDepth = MAX_TEMPLATE_DEPTH,
): string {
  if (!input || !input.includes('{{')) return input;

  function expand(text: string, depth: number, stack: ReadonlySet<string>): string {
    if (depth >= maxDepth || !text.includes('{{')) return text;
    return text.replace(VAR_PATTERN, (fullMatch, rawName: string) => {
      const name = rawName.trim();
      const builtin = resolveBuiltin(name, ctx);
      if (builtin !== null) return builtin;

      if (stack.has(name)) {
        // Cycle detected — stop expanding this token safely.
        return fullMatch;
      }
      if (!Object.prototype.hasOwnProperty.call(ctx.variables, name)) {
        return fullMatch;
      }
      const nextVal = ctx.variables[name] ?? '';
      if (!nextVal.includes('{{')) return nextVal;
      const nextStack = new Set(stack);
      nextStack.add(name);
      return expand(nextVal, depth + 1, nextStack);
    });
  }

  return expand(input, 0, new Set());
}

export function extractTemplateTokens(input: string, ctx: TemplateContext): TemplateToken[] {
  if (!input || !input.includes('{{')) return [];
  const seen = new Set<string>();
  const tokens: TemplateToken[] = [];
  for (const match of input.matchAll(VAR_PATTERN)) {
    const raw = match[0];
    const name = (match[1] ?? '').trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);

    const isBuiltin = name.startsWith('$');
    const isSecret = Boolean(ctx.secretKeys?.has(name));
    if (isBuiltin) {
      const preview = resolveBuiltin(name, ctx);
      tokens.push({
        raw,
        name,
        isBuiltin: true,
        isSecret: false,
        resolved: preview !== null,
        preview: preview ?? 'unknown builtin',
      });
      continue;
    }

    const exists = Object.prototype.hasOwnProperty.call(ctx.variables, name) || isSecret;
    const resolvedVal =
      exists && !isSecret ? resolveTemplateString(ctx.variables[name] ?? '', ctx) : '';
    tokens.push({
      raw,
      name,
      isBuiltin: false,
      isSecret,
      resolved: exists,
      preview: isSecret
        ? '••• (encrypted secret)'
        : exists
          ? resolvedVal || '(empty)'
          : 'undefined',
    });
  }
  return tokens;
}

/* ── Path Parameter Detection & Substitution ({param} / :param) ── */

const BRACE_PATH_PARAM_RE = /(?<!\{)\{([a-zA-Z_][a-zA-Z0-9_.-]*)\}(?!\})/gu;
const COLON_PATH_PARAM_RE = /(?<=\/):([a-zA-Z_][a-zA-Z0-9_.-]*)(?=\/|$)/gu;

function splitUrlParts(url: string): { origin: string; path: string; suffix: string } {
  if (!url) return { origin: '', path: '', suffix: '' };
  let suffixIdx = url.length;
  const qIdx = url.indexOf('?');
  const hIdx = url.indexOf('#');
  if (qIdx >= 0 && qIdx < suffixIdx) suffixIdx = qIdx;
  if (hIdx >= 0 && hIdx < suffixIdx) suffixIdx = hIdx;

  const beforeSuffix = url.slice(0, suffixIdx);
  const suffix = url.slice(suffixIdx);

  const schemeIdx = beforeSuffix.indexOf('://');
  if (schemeIdx >= 0) {
    const slashIdx = beforeSuffix.indexOf('/', schemeIdx + 3);
    if (slashIdx < 0) {
      return { origin: beforeSuffix, path: '', suffix };
    }
    return {
      origin: beforeSuffix.slice(0, slashIdx),
      path: beforeSuffix.slice(slashIdx),
      suffix,
    };
  }

  // Handle leading {{baseUrl}}/repos/{owner}/{repo}
  const leadingVarMatch = beforeSuffix.match(/^\{\{\s*[a-zA-Z0-9_$.-]+\s*\}\}/u);
  if (leadingVarMatch) {
    const prefixLen = leadingVarMatch[0].length;
    return {
      origin: beforeSuffix.slice(0, prefixLen),
      path: beforeSuffix.slice(prefixLen),
      suffix,
    };
  }

  return { origin: '', path: beforeSuffix, suffix };
}

/**
 * Extracts unique path parameter names in order of appearance from the URL pathname.
 * Supports OpenAPI `{param}` and Express/Postman `/:param` syntax while ignoring
 * `{{envVar}}`, scheme/host/port, query strings, and hash fragments.
 */
export function extractPathParamNames(url: string): string[] {
  const { path } = splitUrlParts(url);
  if (!path) return [];

  const matches: Array<{ index: number; name: string }> = [];
  for (const m of path.matchAll(BRACE_PATH_PARAM_RE)) {
    if (m[1] && typeof m.index === 'number') {
      matches.push({ index: m.index, name: m[1] });
    }
  }
  for (const m of path.matchAll(COLON_PATH_PARAM_RE)) {
    if (m[1] && typeof m.index === 'number') {
      matches.push({ index: m.index, name: m[1] });
    }
  }
  matches.sort((a, b) => a.index - b.index);

  const seen = new Set<string>();
  const names: string[] = [];
  for (const item of matches) {
    if (!seen.has(item.name)) {
      seen.add(item.name);
      names.push(item.name);
    }
  }
  return names;
}

/**
 * Synchronizes URL path placeholders against existing saved pathParams rows,
 * falling back to OpenAPI docMeta path parameter examples/descriptions when a
 * parameter has not been explicitly saved yet.
 */
export function syncPathParams(
  url: string,
  existing?: readonly KeyValueRow[],
  docParams?: readonly EndpointParameterDoc[],
): KeyValueRow[] {
  const names = extractPathParamNames(url);
  if (names.length === 0) return [];

  const existingByKey = new Map<string, KeyValueRow>();
  if (existing) {
    for (const row of existing) {
      if (row.key && !existingByKey.has(row.key)) {
        existingByKey.set(row.key, row);
      }
    }
  }

  const docByKey = new Map<string, EndpointParameterDoc>();
  if (docParams) {
    for (const p of docParams) {
      if (p.in === 'path' && p.name && !docByKey.has(p.name)) {
        docByKey.set(p.name, p);
      }
    }
  }

  const normalizeParamType = (raw?: string): ParamValueType | undefined => {
    if (!raw) return undefined;
    const lower = raw.trim().toLowerCase();
    return (PARAM_VALUE_TYPES as readonly string[]).includes(lower)
      ? (lower as ParamValueType)
      : undefined;
  };

  return names.map((name) => {
    const prev = existingByKey.get(name);
    const doc = docByKey.get(name);
    const docType = normalizeParamType(doc?.type);
    if (prev) {
      return {
        ...prev,
        key: name,
        required: prev.required ?? doc?.required ?? true,
        ...(prev.type ? {} : docType ? { type: docType } : {}),
        ...(prev.description ? {} : doc?.description ? { description: doc.description } : {}),
      };
    }
    const initialValue =
      doc?.example !== undefined && doc.example !== ''
        ? String(doc.example)
        : doc?.defaultValue !== undefined && doc.defaultValue !== ''
          ? String(doc.defaultValue)
          : '';
    return {
      id: `path-${name}`,
      key: name,
      value: initialValue,
      enabled: true,
      required: doc?.required ?? true,
      ...(docType ? { type: docType } : {}),
      ...(doc?.description ? { description: doc.description } : {}),
    };
  });
}

/**
 * Substitutes enabled, non-empty path parameters into the URL pathname only,
 * applying `encodeURIComponent` so values cannot inject host/query/fragment syntax.
 */
export function applyPathParamsToUrl(
  url: string,
  pathParams: readonly KeyValueRow[] | undefined,
  resolveValue: (raw: string) => string = (v) => v,
  encodePath = true,
): string {
  if (!url || !pathParams || pathParams.length === 0) return url;
  const { origin, path, suffix } = splitUrlParts(url);
  if (!path) return url;

  const valueMap = new Map<string, string>();
  for (const row of pathParams) {
    if (!row.enabled || !row.key.trim()) continue;
    const resolved = resolveValue(row.value);
    if (resolved !== '') {
      valueMap.set(row.key.trim(), resolved);
    }
  }
  if (valueMap.size === 0) return url;

  const sanitizeRawPathSegment = (val: string): string => {
    const escaped = val
      .replace(/\?/gu, '%3F')
      .replace(/#/gu, '%23')
      .replace(/\r/gu, '%0D')
      .replace(/\n/gu, '%0A')
      .replace(/\\/gu, '%5C');
    // Strip dot-segments (`..` and `%2e` variants) so WHATWG URL parsing cannot traverse upward
    return escaped
      .split('/')
      .filter((seg) => {
        const norm = seg.replace(/%2e/giu, '.');
        return norm !== '..';
      })
      .join('/');
  };
  const formatVal = (val: string) =>
    encodePath ? encodeURIComponent(val) : sanitizeRawPathSegment(val);
  let nextPath = path.replace(BRACE_PATH_PARAM_RE, (full, name: string) => {
    const val = valueMap.get(name);
    return val !== undefined ? formatVal(val) : full;
  });
  nextPath = nextPath.replace(COLON_PATH_PARAM_RE, (full, name: string) => {
    const val = valueMap.get(name);
    return val !== undefined ? formatVal(val) : full;
  });

  return `${origin}${nextPath}${suffix}`;
}

/* ── Capsule Address Bar BaseURL Chip Helpers ── */

export interface SplitBaseUrlResult {
  /** Prefix displayed inside the read-only BaseURL chip (e.g. `{{baseUrl}}` or `https://api.example.com`). */
  basePrefix: string;
  /** Editable path + query + fragment portion (e.g. `/v1/users/{id}?limit=10`). */
  pathPart: string;
  /** Whether the URL is bound to an active BaseURL prefix chip. */
  bound: boolean;
}

const LEADING_BASE_VAR_RE = /^\{\{\s*baseUrl\s*\}\}/u;
const FULL_ORIGIN_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]+)(.*)$/u;

/**
 * Splits an endpoint URL into a BaseURL chip prefix and an editable path/query portion.
 * Matches `{{baseUrl}}...`, an explicit activeBaseUrl prefix, or a relative `/...` path
 * when `activeBaseUrl` is available. Standalone full URLs with a different origin remain unbound.
 */
export function splitEndpointBaseUrl(
  rawUrl: string,
  activeBaseUrl?: string | null,
): SplitBaseUrlResult {
  const url = rawUrl ?? '';
  const cleanActive = (activeBaseUrl ?? '').trim().replace(/\/+$/u, '');

  const tplMatch = url.match(LEADING_BASE_VAR_RE);
  if (tplMatch) {
    return {
      basePrefix: tplMatch[0],
      pathPart: url.slice(tplMatch[0].length),
      bound: true,
    };
  }

  if (cleanActive) {
    if (url === cleanActive) {
      return { basePrefix: cleanActive, pathPart: '', bound: true };
    }
    if (
      url.startsWith(`${cleanActive}/`) ||
      url.startsWith(`${cleanActive}?`) ||
      url.startsWith(`${cleanActive}#`)
    ) {
      return {
        basePrefix: cleanActive,
        pathPart: url.slice(cleanActive.length),
        bound: true,
      };
    }
    if (url.startsWith('/')) {
      return {
        basePrefix: cleanActive,
        pathPart: url,
        bound: true,
      };
    }
  }

  return {
    basePrefix: '',
    pathPart: url,
    bound: false,
  };
}

/**
 * Recombines a BaseURL chip prefix with an edited path input.
 * If the user pastes a full URL (`http://...`, `https://...`, or `{{...}}...`) into the path input,
 * it replaces the entire URL cleanly instead of producing double-origin concatenation.
 */
export function mergeEndpointBaseUrl(basePrefix: string, nextPathInput: string): string {
  const trimmed = nextPathInput.trim();
  if (FULL_ORIGIN_RE.test(trimmed) || /^\{\{\s*[a-zA-Z0-9_$.-]+\s*\}\}/u.test(trimmed)) {
    return trimmed;
  }
  const cleanPrefix = basePrefix.trim().replace(/\/+$/u, '');
  if (!cleanPrefix) return nextPathInput;
  if (!nextPathInput) return cleanPrefix;
  if (
    nextPathInput.startsWith('/') ||
    nextPathInput.startsWith('?') ||
    nextPathInput.startsWith('#')
  ) {
    return `${cleanPrefix}${nextPathInput}`;
  }
  return `${cleanPrefix}/${nextPathInput}`;
}
