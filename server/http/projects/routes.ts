/**
 * @file 提供项目绑定、目录选择和项目文件查询。
 * @implementation 保留取目录窗口的互斥和断连取消，并在读取前核对会话的项目归属；单文件读取附带 mtimeMs 供编辑器乐观锁校验，原始文件流端点支持只读 Range 媒体预览，并暴露只读压缩包目录/条目流与 PPTX 幻灯片解析端点。
 * @updated 2026-12-25T11:30:00-08:00
 */
import { z } from 'zod';
import { resolveRealPathOrOriginal } from '#server/infra/platform/fs-safe.js';
import { desktopBrowserAccessUpdateSchema } from '#shared/desktop/browser.js';
import { AppError } from '#shared/errors.js';
import type { DesktopBrowserAccess } from '#server/infra/desktop/browser-access.js';
import { findProjectFiles, listProjectFiles } from '#server/infra/attachments/files.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import { readProjectFileRawWithMeta, readProjectFileWithMeta } from '#server/modules/lsp/index.js';
import type { ProjectService } from '#server/modules/projects/index.js';
import type { pickProjectDirectory } from '#server/infra/attachments/project-picker.js';
import type { Store } from '#server/store.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import { json, page } from '../response.js';
import type { RouteHandler } from '../types.js';
import { listProjectArchiveEntries, streamProjectArchiveEntry } from './archive-preview.js';
import { streamProjectRawFile } from './raw-file.js';

export function createProjectRoutes({
  projects,
  store,
  worktrees,
  browserAccess,
  pickDirectory,
  onDirectoryPicked,
  isShuttingDown,
  maxRawBytes,
}: {
  projects: ProjectService;
  store: Pick<Store, 'get' | 'sideChats' | 'gitWorktrees'>;
  worktrees: Pick<DevelopmentWorktrees, 'resolveSession'>;
  browserAccess: Pick<DesktopBrowserAccess, 'read' | 'update'>;
  pickDirectory: typeof pickProjectDirectory;
  onDirectoryPicked?(pickedPath: string): void;
  isShuttingDown(): boolean;
  maxRawBytes?: number;
}): { route: RouteHandler; cancelPicker(): void } {
  let directoryPicker: AbortController | undefined;

  async function resolveProjectDirectory(projectId: string, url: URL) {
    const project = store.get('projects', projectId);
    const sessionId = url.searchParams.get('sessionId');
    const session = sessionId ? store.get('sessions', z.uuid().parse(sessionId)) : undefined;
    if (session && session.projectId !== project.id)
      throw new AppError('CONTEXT_DENIED', '会话不属于此项目。', 403);
    if (session) {
      const sideChat = store.sideChats.get(session.id);
      if (sideChat?.promoted === false) {
        const workspace = store.gitWorktrees.forSession(session.id);
        if (
          sideChat.mode !== 'project' ||
          workspace?.mode !== 'linked' ||
          workspace.projectId !== project.id
        )
          throw new AppError('CONTEXT_DENIED', '侧聊没有可访问的独立项目工作区。', 403);
      }
    }
    const directory = session ? await worktrees.resolveSession(session) : project.path;
    return { directory, session };
  }

  const route: RouteHandler = async ({ req, res, url, parts, method }) => {
    if (parts[0] !== 'api' || parts[1] !== 'projects') return false;
    if (parts.length === 2 && method === 'GET') return json(res, page(await projects.list(), url));
    if (parts.length === 3 && parts[2] === 'pick-directory' && method === 'POST') {
      await body(req);
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      if (directoryPicker)
        throw new AppError(
          'PROJECT_PICKER_BUSY',
          '系统目录选择框已打开，请先完成或取消选择。',
          409,
        );
      const picker = new AbortController();
      directoryPicker = picker;
      const cancel = () => picker.abort();
      res.once('close', cancel);
      try {
        const pickedPath = await pickDirectory(picker.signal);
        if (pickedPath) {
          const resolvedPath = await resolveRealPathOrOriginal(pickedPath);
          onDirectoryPicked?.(resolvedPath);
        }
        return json(res, { path: pickedPath });
      } finally {
        res.off('close', cancel);
        directoryPicker = undefined;
      }
    }
    if (parts.length === 2 && method === 'POST') {
      const input = z
        .object({ path: z.string().min(1).max(2000), requireGit: z.boolean().optional() })
        .parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const { project, created } = await projects.bind(input.path, input.requireGit, signal);
        return json(res, { project }, created ? 201 : 200);
      });
    }
    const projectId = parts[2];
    if (projectId === undefined) return false;
    if (
      parts.length === 5 &&
      parts[3] === 'files' &&
      parts[4] === 'raw' &&
      (method === 'GET' || method === 'HEAD')
    ) {
      const { directory, session } = await resolveProjectDirectory(projectId, url);
      const path = url.searchParams.get('path') || '';
      const handled = await streamProjectRawFile({
        req,
        res,
        directory,
        relativePath: path,
        method,
        ...(maxRawBytes !== undefined ? { maxBytes: maxRawBytes } : {}),
      });
      if (session) store.get('sessions', session.id);
      return handled;
    }
    if (parts.length === 5 && parts[3] === 'files' && parts[4] === 'archive' && method === 'GET') {
      const { directory, session } = await resolveProjectDirectory(projectId, url);
      const path = url.searchParams.get('path') || '';
      const listing = await listProjectArchiveEntries({ directory, relativePath: path });
      if (session) store.get('sessions', session.id);
      return json(res, listing);
    }
    if (
      parts.length === 6 &&
      parts[3] === 'files' &&
      parts[4] === 'archive' &&
      parts[5] === 'entry' &&
      method === 'GET'
    ) {
      const { directory, session } = await resolveProjectDirectory(projectId, url);
      const path = url.searchParams.get('path') || '';
      const entryPath = url.searchParams.get('entry') || '';
      const handled = await streamProjectArchiveEntry({
        res,
        directory,
        relativePath: path,
        entryPath,
      });
      if (session) store.get('sessions', session.id);
      return handled;
    }
    if (parts.length !== 4) return false;
    if (parts[3] === 'desktop-browser') {
      if (method === 'GET') return json(res, browserAccess.read(projectId));
      if (method === 'PATCH')
        return json(
          res,
          browserAccess.update(projectId, desktopBrowserAccessUpdateSchema.parse(await body(req))),
        );
    }
    if (method === 'GET' && (parts[3] === 'files' || parts[3] === 'file')) {
      const { directory, session } = await resolveProjectDirectory(projectId, url);
      const path = url.searchParams.get('path') || '';
      const query = url.searchParams.get('query');
      if (parts[3] === 'file') {
        const accept = (req.headers.accept ?? '').toLowerCase();
        if (accept.includes('text/plain') && !accept.includes('application/json')) {
          const raw = await readProjectFileRawWithMeta(directory, path);
          if (session) store.get('sessions', session.id);
          res.writeHead(200, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Length': String(raw.bytes.byteLength),
            'X-Atelier-Path': encodeURIComponent(raw.path),
            'X-Atelier-Mtime-Ms': String(raw.mtimeMs),
            'X-Atelier-Byte-Size': String(raw.byteSize),
            ...(raw.readOnly ? { 'X-Atelier-Read-Only': '1' } : {}),
          });
          res.end(raw.bytes);
          return true;
        }
      }
      const result =
        parts[3] === 'files'
          ? query === null
            ? await listProjectFiles(directory, path)
            : await findProjectFiles(directory, query)
          : await readProjectFileWithMeta(directory, path);
      if (session) store.get('sessions', session.id);
      return json(res, result);
    }
    return false;
  };
  return { route, cancelPicker: () => directoryPicker?.abort() };
}
