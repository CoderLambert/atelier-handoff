/**
 * @file 统一构造宿主 Monaco 模型 URI（强制使用 monaco.Uri.from 避免特殊字符截断）。
 * @implementation 处理空格、#、?、% 与 Windows 盘符，并提供 @external/ 外部只读路径判定。
 * @updated 2026-12-22T04:14:00-08:00
 */
import type * as Monaco from 'monaco-editor';

export const EXTERNAL_VIRTUAL_PATH_PREFIX = '@external/';

export function isExternalVirtualPath(filePath: string | null | undefined): boolean {
  return typeof filePath === 'string' && filePath.startsWith(EXTERNAL_VIRTUAL_PATH_PREFIX);
}

export function normalizeAtelierUriFilePath(filePath: string): string {
  const stripped = filePath.replace(/^\/+/u, '');
  if (stripped.startsWith(EXTERNAL_VIRTUAL_PATH_PREFIX)) {
    const rest = stripped.slice(EXTERNAL_VIRTUAL_PATH_PREFIX.length);
    const winDrive = /^([A-Za-z]):\/(.*)$/u.exec(rest);
    if (winDrive && winDrive[1]) {
      return `${EXTERNAL_VIRTUAL_PATH_PREFIX}${winDrive[1].toLowerCase()}:/${winDrive[2] ?? ''}`;
    }
  }
  return stripped;
}

export function buildAtelierModelUri(
  monaco: Pick<typeof Monaco, 'Uri'>,
  projectId: string | undefined,
  filePath: string,
): Monaco.Uri {
  const normalized = normalizeAtelierUriFilePath(filePath);
  return monaco.Uri.from({
    scheme: 'atelier',
    authority: projectId ? encodeURIComponent(projectId) : 'local',
    path: `/${normalized}`,
  });
}

export interface StructuredAtelierUriLike {
  readonly scheme: string;
  readonly authority?: string;
  readonly path: string;
}

export function parseAtelierModelUri(
  uri: StructuredAtelierUriLike | null | undefined,
): { readonly projectId: string; readonly relPath: string } | null {
  if (!uri || uri.scheme !== 'atelier' || !uri.authority || uri.authority === 'local') {
    return null;
  }
  let projectId: string;
  try {
    projectId = decodeURIComponent(uri.authority);
  } catch {
    return null;
  }
  const relPath = uri.path.replace(/^\/+/u, '');
  if (!projectId || !relPath || isExternalVirtualPath(relPath)) return null;
  return { projectId, relPath };
}
