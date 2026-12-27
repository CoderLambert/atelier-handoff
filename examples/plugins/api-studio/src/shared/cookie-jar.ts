/**
 * @file 提供 RFC 6265 兼容的本地 Cookie Jar 存储匹配、Set-Cookie 解析与请求头安全合并工具。
 * @implementation 支持 Domain 后缀匹配（防止跨站 Cookie 注入与 IP 字面量误匹配）、Path 前缀边界校验、Secure 仅限 HTTPS、Expires/Max-Age 过期淘汰，并将所有 Cookie 值自动登记为敏感脱敏值，避免泄漏到历史记录、cURL 与 Actual Request。
 * @updated 2026-12-19T07:20:00-08:00
 */
import type { CookieJarEntry, KeyValueRow } from './types.js';

export const MAX_COOKIE_JAR_ENTRIES = 500;

const IP_LITERAL_RE = /^(\d{1,3}\.){3}\d{1,3}$|^\[?[0-9a-fA-F:]+\]?$/u;

export function normalizeCookieDomain(raw: string): string {
  return raw.trim().replace(/^\.+/u, '').toLowerCase();
}

export function normalizeCookiePath(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || !trimmed.startsWith('/')) return '/';
  return trimmed;
}

export function defaultCookiePathFromUrl(pathname: string): string {
  if (!pathname || !pathname.startsWith('/')) return '/';
  const lastSlash = pathname.lastIndexOf('/');
  if (lastSlash <= 0) return '/';
  return pathname.slice(0, lastSlash);
}

/**
 * RFC 6265 domain-match:
 * - Exact match always succeeds.
 * - Suffix match (`requestHost.endsWith('.' + cookieDomain)`) succeeds only for non-IP hostnames
 *   when the cookie is not host-only.
 */
export function domainMatchesCookie(
  cookieDomain: string,
  requestHost: string,
  hostOnly = false,
): boolean {
  const cd = normalizeCookieDomain(cookieDomain);
  const rh = requestHost.trim().toLowerCase();
  if (!cd || !rh) return false;
  if (cd === rh) return true;
  if (hostOnly) return false;
  if (IP_LITERAL_RE.test(rh) || IP_LITERAL_RE.test(cd)) return false;
  return rh.endsWith(`.${cd}`);
}

/**
 * RFC 6265 path-match:
 * - Identical path
 * - `cookiePath` ends with `/` and is a prefix of `requestPath`
 * - `cookiePath` is a prefix of `requestPath` and the next char in `requestPath` is `/`
 */
export function pathMatchesCookie(cookiePath: string, requestPath: string): boolean {
  const cp = normalizeCookiePath(cookiePath);
  const rp = requestPath && requestPath.startsWith('/') ? requestPath : '/';
  if (cp === rp) return true;
  if (rp.startsWith(cp)) {
    if (cp.endsWith('/')) return true;
    if (rp.charAt(cp.length) === '/') return true;
  }
  return false;
}

export function isCookieExpired(
  entry: Pick<CookieJarEntry, 'expires'>,
  nowMs = Date.now(),
): boolean {
  if (!entry.expires) return false;
  const ts = Date.parse(entry.expires);
  if (Number.isNaN(ts)) return false;
  return ts <= nowMs;
}

/**
 * Splits a combined `Set-Cookie` header string safely without breaking on commas
 * inside `Expires=Wed, 21 Oct 2015 07:28:00 GMT`.
 */
export function splitCombinedSetCookieHeader(combined: string): string[] {
  const trimmed = combined.trim();
  if (!trimmed) return [];
  const parts: string[] = [];
  let start = 0;
  let inExpires = false;
  const lower = trimmed.toLowerCase();

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === ';') {
      inExpires = false;
      continue;
    }
    if (!inExpires && lower.startsWith('expires=', i)) {
      const prev = i === 0 ? ';' : trimmed[i - 1];
      if (prev === ';' || prev === ' ' || prev === '\t') {
        inExpires = true;
      }
      continue;
    }
    if (ch === ',' && !inExpires) {
      // Look ahead: a new cookie starts with `token=value` before the next `;` or `,`
      const rest = trimmed.slice(i + 1).trimStart();
      const eqIdx = rest.indexOf('=');
      const semiIdx = rest.indexOf(';');
      if (eqIdx > 0 && (semiIdx < 0 || eqIdx < semiIdx)) {
        parts.push(trimmed.slice(start, i).trim());
        start = i + 1;
      }
    }
  }
  const tail = trimmed.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

export interface ParsedSetCookieUpdate {
  entry: CookieJarEntry;
  deleted: boolean;
}

/**
 * Parses one or more `Set-Cookie` header strings scoped to `requestUrl`.
 * Rejects cookies whose `Domain` attribute does not domain-match the request host.
 */
export function parseSetCookiesForUrl(
  rawSetCookieValues: readonly string[],
  requestUrl: string,
  nowMs = Date.now(),
): ParsedSetCookieUpdate[] {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(requestUrl);
  } catch {
    return [];
  }

  const requestHost = parsedUrl.hostname.toLowerCase();
  const defaultPath = defaultCookiePathFromUrl(parsedUrl.pathname);
  const results: ParsedSetCookieUpdate[] = [];
  const nowIso = new Date(nowMs).toISOString();

  for (const rawLine of rawSetCookieValues) {
    const segments = rawLine
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    if (segments.length === 0) continue;

    const first = segments[0] ?? '';
    const eqIdx = first.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = first.slice(0, eqIdx).trim();
    const value = first.slice(eqIdx + 1).trim();
    if (!name) continue;

    let domain = requestHost;
    let hostOnly = true;
    let path = defaultPath;
    let expires: string | undefined;
    let maxAgeSeconds: number | undefined;
    let httpOnly = false;
    let secure = false;
    let sameSite: string | undefined;

    for (let i = 1; i < segments.length; i += 1) {
      const seg = segments[i] ?? '';
      const attrEq = seg.indexOf('=');
      const attrName = (attrEq >= 0 ? seg.slice(0, attrEq) : seg).trim().toLowerCase();
      const attrVal = attrEq >= 0 ? seg.slice(attrEq + 1).trim() : '';

      if (attrName === 'domain' && attrVal) {
        const normalized = normalizeCookieDomain(attrVal);
        if (normalized) {
          domain = normalized;
          hostOnly = false;
        }
      } else if (attrName === 'path' && attrVal.startsWith('/')) {
        path = attrVal;
      } else if (attrName === 'max-age' && attrVal) {
        const n = Number(attrVal);
        if (Number.isFinite(n)) {
          maxAgeSeconds = Math.trunc(n);
        }
      } else if (attrName === 'expires' && attrVal) {
        const ts = Date.parse(attrVal);
        if (!Number.isNaN(ts)) {
          expires = new Date(ts).toISOString();
        }
      } else if (attrName === 'httponly') {
        httpOnly = true;
      } else if (attrName === 'secure') {
        secure = true;
      } else if (attrName === 'samesite' && attrVal) {
        sameSite = attrVal;
      }
    }

    // Security: reject public-suffix/single-label Domain (e.g. Domain=com) and cross-domain cookies
    if (!hostOnly && (!domain.includes('.') || !domainMatchesCookie(domain, requestHost, false))) {
      continue;
    }

    // Max-Age takes precedence over Expires per RFC 6265 (clamp to 10 years to prevent Date RangeError)
    const MAX_COOKIE_MAX_AGE_SECONDS = 315_360_000;
    let deleted = false;
    if (maxAgeSeconds !== undefined) {
      if (maxAgeSeconds <= 0) {
        deleted = true;
        expires = new Date(nowMs - 1000).toISOString();
      } else {
        const clampedMaxAge = Math.min(maxAgeSeconds, MAX_COOKIE_MAX_AGE_SECONDS);
        expires = new Date(nowMs + clampedMaxAge * 1000).toISOString();
      }
    } else if (expires && isCookieExpired({ expires }, nowMs)) {
      deleted = true;
    }

    const id = `ck:${domain}:${path}:${name}`;
    results.push({
      deleted,
      entry: {
        id,
        domain,
        hostOnly,
        path,
        name,
        value,
        ...(expires ? { expires } : {}),
        ...(httpOnly ? { httpOnly: true } : {}),
        ...(secure ? { secure: true } : {}),
        ...(sameSite ? { sameSite } : {}),
        enabled: true,
        updatedAt: nowIso,
      },
    });
  }

  return results;
}

/**
 * Applies parsed `Set-Cookie` updates into a Cookie Jar immutably,
 * removing expired/deleted entries and capping total entries.
 */
export function applySetCookiesToJar(
  jar: readonly CookieJarEntry[],
  updates: readonly ParsedSetCookieUpdate[],
  nowMs = Date.now(),
): CookieJarEntry[] {
  const byKey = new Map<string, CookieJarEntry>();
  for (const item of jar) {
    if (isCookieExpired(item, nowMs)) continue;
    const key = `${normalizeCookieDomain(item.domain)}|${normalizeCookiePath(item.path)}|${item.name}`;
    byKey.set(key, item);
  }

  for (const upd of updates) {
    const key = `${normalizeCookieDomain(upd.entry.domain)}|${normalizeCookiePath(upd.entry.path)}|${upd.entry.name}`;
    if (upd.deleted) {
      byKey.delete(key);
    } else {
      byKey.set(key, upd.entry);
    }
  }

  const next = [...byKey.values()];
  if (next.length > MAX_COOKIE_JAR_ENTRIES) {
    next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return next.slice(0, MAX_COOKIE_JAR_ENTRIES);
  }
  return next;
}

/**
 * Finds all enabled, non-expired Cookie Jar entries matching `rawUrl`,
 * enforcing `Secure` only on `https:` and sorting by longest path first.
 */
export function matchCookiesForUrl(
  jar: readonly CookieJarEntry[],
  rawUrl: string,
  nowMs = Date.now(),
): CookieJarEntry[] {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return [];
  }

  const isHttps = parsed.protocol === 'https:';
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname || '/';

  const matched = jar.filter((item) => {
    if (!item.enabled || !item.name.trim()) return false;
    if (isCookieExpired(item, nowMs)) return false;
    if (item.secure && !isHttps) return false;
    if (!domainMatchesCookie(item.domain, host, Boolean(item.hostOnly))) return false;
    if (!pathMatchesCookie(item.path, pathname)) return false;
    return true;
  });

  matched.sort((a, b) => normalizeCookiePath(b.path).length - normalizeCookiePath(a.path).length);
  return matched;
}

/**
 * Merges matching Cookie Jar entries, per-endpoint cookie rows, and any manual
 * `Cookie` header string into a single `Cookie` header value.
 * Precedence: Cookie Jar < manual `Cookie` header < per-endpoint `cookies` rows.
 * Returns all resolved cookie values so the caller can register them in `secretValues`.
 */
export function buildMergedCookieHeader(options: {
  jarCookies: readonly CookieJarEntry[];
  endpointCookies?: readonly KeyValueRow[];
  manualCookieHeader?: string;
  resolveValue?: (raw: string) => string;
}): { cookieHeader: string | null; cookieSecretValues: string[] } {
  const {
    jarCookies,
    endpointCookies = [],
    manualCookieHeader = '',
    resolveValue = (v) => v,
  } = options;
  const pairs = new Map<string, string>();
  const secretValues: string[] = [];

  // 1. Existing manual Cookie header
  if (manualCookieHeader.trim()) {
    for (const part of manualCookieHeader.split(';')) {
      const trimmed = part.trim();
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (name) {
        pairs.set(name, val);
        if (val) secretValues.push(val);
      }
    }
  }

  // 2. Cookie Jar entries (only if not already overridden by manual header? Wait:
  //    if manual header has explicit cookie, let manual or endpoint win; let's have
  //    Jar as base, then manual Cookie header, then explicit endpoint.cookies rows!)
  const ordered = new Map<string, string>();
  for (const ck of jarCookies) {
    if (!ck.enabled || !ck.name.trim()) continue;
    ordered.set(ck.name.trim(), ck.value);
    if (ck.value) secretValues.push(ck.value);
  }
  for (const [k, v] of pairs.entries()) {
    ordered.set(k, v);
  }
  for (const row of endpointCookies) {
    if (!row.enabled || !row.key.trim()) continue;
    const resolvedKey = resolveValue(row.key.trim());
    const resolvedVal = resolveValue(row.value);
    if (!resolvedKey) continue;
    ordered.set(resolvedKey, resolvedVal);
    if (resolvedVal) secretValues.push(resolvedVal);
  }

  if (ordered.size === 0) {
    return { cookieHeader: null, cookieSecretValues: secretValues };
  }
  const serialized = [...ordered.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  return { cookieHeader: serialized, cookieSecretValues: secretValues };
}

/**
 * Validates, normalizes, prunes expired entries, deduplicates, and enforces
 * `MAX_COOKIE_JAR_ENTRIES` on untrusted Cookie Jar arrays (e.g. from `state.sync`).
 */
export function sanitizeCookieJarEntries(
  rawEntries: readonly unknown[],
  nowMs = Date.now(),
): CookieJarEntry[] {
  const byKey = new Map<string, CookieJarEntry>();
  const nowIso = new Date(nowMs).toISOString();

  for (const raw of rawEntries) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const rawDomain = typeof item.domain === 'string' ? item.domain.trim() : '';
    const rawName = typeof item.name === 'string' ? item.name.trim() : '';
    if (!rawDomain || !rawName) continue;

    const domain = normalizeCookieDomain(rawDomain);
    if (!domain) continue;
    const path = normalizeCookiePath(typeof item.path === 'string' ? item.path : '/');
    const expires =
      typeof item.expires === 'string' && item.expires.trim() ? item.expires.trim() : undefined;
    const sameSite =
      item.sameSite === 'Strict' || item.sameSite === 'Lax' || item.sameSite === 'None'
        ? item.sameSite
        : undefined;
    const key = `${domain}|${path}|${rawName}`;

    const entry: CookieJarEntry = {
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : key,
      domain,
      path,
      name: rawName,
      value: typeof item.value === 'string' ? item.value : String(item.value ?? ''),
      ...(item.secure ? { secure: true } : {}),
      ...(item.httpOnly ? { httpOnly: true } : {}),
      ...(sameSite ? { sameSite } : {}),
      ...(expires ? { expires } : {}),
      ...(item.hostOnly !== undefined ? { hostOnly: Boolean(item.hostOnly) } : {}),
      enabled: item.enabled !== false,
      updatedAt:
        typeof item.updatedAt === 'string' && item.updatedAt.trim() ? item.updatedAt : nowIso,
    };

    if (isCookieExpired(entry, nowMs)) continue;
    byKey.set(key, entry);
  }

  const next = [...byKey.values()];
  if (next.length > MAX_COOKIE_JAR_ENTRIES) {
    next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return next.slice(0, MAX_COOKIE_JAR_ENTRIES);
  }
  return next;
}
