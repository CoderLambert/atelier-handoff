/**
 * @file Markdown 预览中的相对路径链接与工作区图片路径解析工具。
 * @implementation 将 Markdown 中的相对链接（如 AGENTS.md、./docs/guide.md#section、../README.md、URL 编码中文路径）安全归一化为工作区 POSIX 相对路径，严格拦截路径穿越与危险协议。
 * @updated 2026-12-30T10:08:00-08:00
 */

export interface ResolvedMarkdownRelativeLink {
  readonly path: string;
  readonly hash?: string;
}

const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/u;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/u;

const SAFE_WORKSPACE_IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'avif',
  'bmp',
  'ico',
]);

function getParentDir(posixPath: string): string {
  const normalized = posixPath.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(0, idx) : '';
}

function normalizePosixSegments(rawPath: string): string | null {
  const segments = rawPath.replace(/\\/gu, '/').split('/');
  const resolved: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (resolved.length === 0) {
        return null;
      }
      resolved.pop();
      continue;
    }
    resolved.push(segment);
  }
  if (resolved.length === 0) return null;
  if (resolved[0] === '.git') return null;
  return resolved.join('/');
}

/**
 * 将 Markdown 文档内点击的相对链接解析为工作区相对路径。
 * 外部协议（http/https/mailto/javascript 等）、纯 #锚点与越界 ../ 路径均返回 null。
 */
export function resolveMarkdownRelativeLink(
  currentFilePath: string,
  rawHref: string,
): ResolvedMarkdownRelativeLink | null {
  const trimmed = rawHref.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return null;
  if (trimmed.startsWith('#') || trimmed.startsWith('//')) return null;
  if (SCHEME_RE.test(trimmed)) return null;

  let pathPart = trimmed;
  let hash: string | undefined;
  const hashIdx = pathPart.indexOf('#');
  if (hashIdx >= 0) {
    const rawHash = pathPart.slice(hashIdx + 1).trim();
    if (rawHash) hash = rawHash;
    pathPart = pathPart.slice(0, hashIdx);
  }
  const queryIdx = pathPart.indexOf('?');
  if (queryIdx >= 0) {
    pathPart = pathPart.slice(0, queryIdx);
  }
  if (!pathPart) return null;

  let decoded = pathPart;
  try {
    decoded = decodeURIComponent(pathPart);
  } catch {
    return null;
  }
  if (!decoded || CONTROL_CHAR_RE.test(decoded)) return null;

  const isRootRelative = decoded.startsWith('/');
  const baseDir = isRootRelative ? '' : getParentDir(currentFilePath);
  const combined = baseDir ? `${baseDir}/${decoded}` : decoded.replace(/^\/+/u, '');
  const normalized = normalizePosixSegments(combined);
  if (!normalized) return null;

  return hash ? { path: normalized, hash } : { path: normalized };
}

/**
 * 解析 Markdown 中引用的本地工作区图片相对路径；非图片扩展名或外链返回 null。
 */
export function resolveMarkdownWorkspaceImagePath(
  currentFilePath: string,
  rawSrc: string,
): string | null {
  const resolved = resolveMarkdownRelativeLink(currentFilePath, rawSrc);
  if (!resolved) return null;
  const dotIdx = resolved.path.lastIndexOf('.');
  if (dotIdx < 0) return null;
  const ext = resolved.path.slice(dotIdx + 1).toLowerCase();
  if (!SAFE_WORKSPACE_IMAGE_EXTENSIONS.has(ext)) return null;
  return resolved.path;
}
