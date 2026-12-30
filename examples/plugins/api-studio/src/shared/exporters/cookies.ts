/**
 * @file 提供 Set-Cookie 响应头解析、Request Cookie 头解析/序列化与响应下载文件名生成纯函数。
 * @implementation 正确处理 Expires 日期中的逗号，避免误切 Set-Cookie 头部。
 * @updated 2026-12-26T19:35:00-08:00
 */
import type { ParsedCookie, RequestCookieItem } from './redaction.js';

function splitSetCookieHeader(raw: string): string[] {
  const out: string[] = [];
  let start = 0;
  let inExpires = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\n') {
      const part = raw.slice(start, i).trim();
      if (part) out.push(part);
      start = i + 1;
      inExpires = false;
      continue;
    }
    if (ch === ';') {
      inExpires = false;
      const tail = raw
        .slice(i + 1)
        .trimStart()
        .toLowerCase();
      if (tail.startsWith('expires=')) {
        inExpires = true;
      }
      continue;
    }
    if (ch === ',') {
      if (inExpires) {
        // Skip the single comma inside HTTP-date (e.g. "Wed, 21 Oct 2026 07:28:00 GMT")
        // and immediately clear inExpires so a subsequent ", next=val" cookie still splits.
        inExpires = false;
        continue;
      }
      // Only treat comma as cookie delimiter when the next token looks like `name=value`
      const rest = raw.slice(i + 1).trimStart();
      if (/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+=/u.test(rest)) {
        const part = raw.slice(start, i).trim();
        if (part) out.push(part);
        start = i + 1;
      }
    }
  }
  const last = raw.slice(start).trim();
  if (last) out.push(last);
  return out;
}

export function parseSetCookieHeaders(headers: Record<string, string>): ParsedCookie[] {
  const rawValues: string[] = [];
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'set-cookie' && v.trim()) {
      rawValues.push(...splitSetCookieHeader(v));
    }
  }
  const cookies: ParsedCookie[] = [];
  for (const line of rawValues) {
    const parts = line
      .split(';')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 0) continue;
    const first = parts[0];
    if (first === undefined) continue;
    const eqIdx = first.indexOf('=');
    if (eqIdx <= 0) continue;

    const cookie: ParsedCookie = {
      name: first.slice(0, eqIdx).trim(),
      value: first.slice(eqIdx + 1).trim(),
      httpOnly: false,
      secure: false,
    };

    for (let i = 1; i < parts.length; i++) {
      const attr = parts[i];
      if (attr === undefined) continue;
      const attrEq = attr.indexOf('=');
      const attrName = (attrEq >= 0 ? attr.slice(0, attrEq) : attr).trim().toLowerCase();
      const attrVal = attrEq >= 0 ? attr.slice(attrEq + 1).trim() : '';
      if (attrName === 'domain') cookie.domain = attrVal;
      else if (attrName === 'path') cookie.path = attrVal;
      else if (attrName === 'expires') cookie.expires = attrVal;
      else if (attrName === 'max-age') cookie.maxAge = attrVal;
      else if (attrName === 'samesite') cookie.sameSite = attrVal;
      else if (attrName === 'httponly') cookie.httpOnly = true;
      else if (attrName === 'secure') cookie.secure = true;
    }
    cookies.push(cookie);
  }
  return cookies;
}

export function buildResponseDownloadFilename(endpointName: string, contentType: string): string {
  const slug =
    endpointName
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 48) || 'response';
  const lowerCt = contentType.toLowerCase();
  const ext = lowerCt.includes('json')
    ? 'json'
    : lowerCt.includes('html')
      ? 'html'
      : lowerCt.includes('xml')
        ? 'xml'
        : lowerCt.includes('csv')
          ? 'csv'
          : 'txt';
  return `${slug}.${ext}`;
}

/* ── Multi-Language Code Samples (Strictly Redacted) ── */

export function parseRequestCookieHeader(raw: string): RequestCookieItem[] {
  if (!raw || !raw.trim()) return [];
  const items: RequestCookieItem[] = [];
  for (const segment of raw.split(';')) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (key) {
      items.push({ key, value, enabled: true });
    }
  }
  return items;
}

export function serializeRequestCookieHeader(items: readonly RequestCookieItem[]): string {
  const parts: string[] = [];
  for (const item of items) {
    if (!item.enabled) continue;
    const key = item.key.replace(/[;\r\n=]/gu, '').trim();
    if (!key) continue;
    const value = item.value.replace(/[;\r\n]/gu, '').trim();
    parts.push(`${key}=${value}`);
  }
  return parts.join('; ');
}

/* ── Multi-Server URL Switcher Helper ── */
