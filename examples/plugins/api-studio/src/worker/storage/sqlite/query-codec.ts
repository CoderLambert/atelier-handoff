/**
 * @file 提供 SQLite 存储层的安全 JSON 解析、FTS5 查询转义与接口索引投影函数。
 * @implementation 隔离无状态序列化与全文检索词法转义逻辑，供集合仓储、Schema 仓储与工作区仓储复用。
 * @updated 2026-12-26T19:45:00-08:00
 */
import type { ApiEndpoint, EndpointIndexItem } from '../../../shared/types.js';

export function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Safely converts an arbitrary user/Agent search string (which may contain REST path syntax
 * like `/repos/{owner}/{repo}/issues` or `v3:beta`) into a valid FTS5 MATCH expression.
 * Returns null when no alphanumeric/CJK tokens exist (caller falls back to LIKE).
 */
export function buildSafeFtsQuery(rawQuery: string): string | null {
  const tokens = rawQuery
    .trim()
    .split(/[^a-zA-Z0-9_\u4e00-\u9fff]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 12);
  if (tokens.length === 0) return null;
  return tokens.map((tok) => `"${tok.replace(/"/g, '""')}"*`).join(' AND ');
}

export function extractEndpointTags(ep: ApiEndpoint): string[] {
  return Array.isArray(ep.docMeta?.tags)
    ? ep.docMeta.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : [];
}

export function toEndpointIndexItem(ep: ApiEndpoint): EndpointIndexItem {
  const tags = extractEndpointTags(ep);
  const cases = Array.isArray(ep.cases)
    ? ep.cases.map((c) => ({ id: c.id, name: c.name }))
    : undefined;
  return {
    id: ep.id,
    folderId: ep.folderId ?? null,
    name: ep.name,
    method: ep.method,
    url: ep.url,
    ...(ep.description ? { description: ep.description.slice(0, 160) } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    hasResponseSchema: Boolean(ep.responseSchema),
    ...(cases && cases.length > 0 ? { caseCount: cases.length, cases } : {}),
    updatedAt: ep.updatedAt,
  };
}
