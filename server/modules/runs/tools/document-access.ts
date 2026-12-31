/**
 * @file 隔离父运行的文档附件视图和动态子任务文件读取。
 * @implementation 仅清单原路径可走附件授权；动态角色不允许通过路径别名或包含视图的搜索目录绕过附件复核。
 * @updated 2027-01-01T00:34:00+08:00
 */
import { lstat, realpath, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { FileRecords } from '#server/infra/attachments/artifacts.js';
import { readProjectText } from '#server/infra/attachments/files.js';
import { isPathInside, pathsEqual } from '#server/infra/platform/path.js';
import { AppError } from '#shared/errors.js';

export function documentAccess({
  workingDirectory,
  documentPaths,
  files,
  sessionId,
  native,
  allowed,
}: {
  workingDirectory: string;
  documentPaths: ReadonlyMap<string, string>;
  files: FileRecords;
  sessionId: string;
  native: boolean;
  allowed: (capability: 'read' | 'attachments') => boolean;
}) {
  async function excludeViews(path: unknown, recursive: boolean) {
    if (!documentPaths.size) return;
    if (typeof path !== 'string' || path.startsWith('~')) throw new Error('无法确认附件读取范围。');
    // Controlled tools already reject symlinks and multiple links. Do not probe
    // untrusted paths outside the workspace before the controlled read guard.
    const resolved = resolve(workingDirectory, path);
    const target = native ? await realpath(resolved) : resolved;
    const metadata = native ? await stat(target, { bigint: true }) : undefined;
    for (const view of documentPaths.keys()) {
      if (recursive ? isPathInside(target, view) : pathsEqual(target, view))
        throw new Error('本轮未开放附件读取。');
      // Searching a directory may reach an alias even when the search root itself
      // is unrelated to the view. A multiply linked view has no unique safe path.
      if (recursive) {
        const original = await lstat(view);
        if (!original.isFile() || original.nlink !== 1)
          throw new Error('附件视图不唯一，无法确认搜索范围。');
      }
      if (metadata?.isFile() && metadata.nlink > 1n) {
        const original = await stat(view, { bigint: true });
        if (metadata.dev === original.dev && metadata.ino === original.ino)
          throw new Error('本轮未开放附件读取。');
      }
    }
  }
  return {
    excludeSearch: (path: unknown) => excludeViews(path === undefined ? '.' : path, true),
    async read(path: unknown, access: { dynamic: boolean; attachments: boolean }) {
      if (typeof path !== 'string') throw new Error('缺少文件路径。');
      const attachment = documentPaths.get(path);
      if (attachment) {
        if (!access.attachments || !allowed('attachments')) throw new Error('本轮未开放附件读取。');
        files.attachmentFile(attachment, sessionId);
        const metadata = await lstat(path);
        if (!metadata.isFile() || metadata.nlink !== 1)
          throw new AppError('ATTACHMENT_UNAVAILABLE', '附件读取视图不可用。', 404);
        return;
      }
      if (!native && !allowed('read')) throw new Error('工具未开放。');
      if (access.dynamic) await excludeViews(path, false);
      if (!native) await readProjectText(workingDirectory, path);
    },
  };
}
