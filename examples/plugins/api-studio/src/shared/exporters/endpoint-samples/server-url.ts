/**
 * @file 提供单接口服务器地址匹配与切换纯函数。
 * @implementation 按最长前缀匹配已知 servers 列表，兼容根相对路径、`{{baseUrl}}` 模板及绝对 URL origin 替换。
 * @updated 2026-12-29T23:25:00-08:00
 */
import type { ApiServerSpec } from '../../types.js';

export function matchEndpointServerUrl(
  currentUrl: string,
  knownServers: readonly ApiServerSpec[],
): string {
  const normalizedList = knownServers.map((s) => {
    const t = s.url.trim();
    return t === '/' ? '/' : t.replace(/\/+$/u, '');
  });
  const sorted = normalizedList.filter((u) => u && u !== '/').sort((a, b) => b.length - a.length);
  for (const base of sorted) {
    if (currentUrl === base) return base;
    if (currentUrl.startsWith(base)) {
      const nextChar = currentUrl.charAt(base.length);
      if (nextChar === '/' || nextChar === '?' || nextChar === '#') {
        return base;
      }
    }
  }
  if (currentUrl.startsWith('/') && normalizedList.includes('/')) {
    return '/';
  }
  return knownServers[0]?.url ?? '';
}

export function replaceEndpointServerUrl(
  currentUrl: string,
  knownServers: readonly ApiServerSpec[],
  nextServerUrl: string,
): string {
  const rawNext = nextServerUrl.trim();
  if (!rawNext) return currentUrl;
  const isRootRelative = rawNext === '/';
  const nextBase = isRootRelative ? '' : rawNext.replace(/\/+$/u, '');
  if (!isRootRelative && !nextBase) return currentUrl;

  const trimmed = currentUrl.trim();
  if (!trimmed) return isRootRelative ? '/' : nextBase;

  const joinBase = (rest: string): string => {
    if (isRootRelative) {
      if (!rest) return '/';
      return rest.startsWith('/') ? rest : `/${rest}`;
    }
    return `${nextBase}${rest}`;
  };

  // 1. Match longest known server prefix first (preserves base paths like /v2)
  const sorted = [...knownServers]
    .map((s) => s.url.trim().replace(/\/+$/u, ''))
    .filter((u) => u && u !== '/')
    .sort((a, b) => b.length - a.length);
  for (const base of sorted) {
    if (trimmed === base) return isRootRelative ? '/' : nextBase;
    if (trimmed.startsWith(base)) {
      const rest = trimmed.slice(base.length);
      if (!rest || rest.startsWith('/') || rest.startsWith('?') || rest.startsWith('#')) {
        return joinBase(rest);
      }
    }
  }

  // 2. Match {{baseUrl}} template prefix
  if (trimmed.startsWith('{{baseUrl}}')) {
    const rest = trimmed.slice('{{baseUrl}}'.length);
    if (!rest || rest.startsWith('/') || rest.startsWith('?') || rest.startsWith('#')) {
      return joinBase(rest);
    }
  }

  // 3. Fallback: replace origin of any valid absolute URL (unescape template braces on pathname only)
  try {
    const parsed = new URL(trimmed);
    const decodedPath = parsed.pathname.replace(/%7B/giu, '{').replace(/%7D/giu, '}');
    const tail = `${decodedPath}${parsed.search}${parsed.hash}`;
    if (isRootRelative) return tail || '/';
    return `${nextBase}${tail === '/' ? '' : tail}`;
  } catch {
    if (isRootRelative) return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return trimmed.startsWith('/') ? `${nextBase}${trimmed}` : `${nextBase}/${trimmed}`;
  }
}
