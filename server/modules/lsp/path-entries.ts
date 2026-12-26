/**
 * @file 提供项目内相对路径目录列举辅助函数（供 LSP 相对路径补全路由复用）。
 * @implementation 校验路径边界不逃逸 projectRoot，过滤 .git/node_modules/.DS_Store 并按目录优先排序返回最多 100 项。
 * @updated 2026-12-26T08:02:00-06:00
 */
import { readdir } from 'node:fs/promises';
import { dirname, posix } from 'node:path';
import type { LspPathEntry } from '#shared/lsp/index.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';

const MAX_PATH_ENTRIES = 100;
const IGNORED_PATH_ENTRY_NAMES = new Set(['.git', 'node_modules', '.DS_Store']);

export async function listRelativePathEntries(
  projectRoot: string,
  fromPath: string,
  dirPrefix: string,
): Promise<readonly LspPathEntry[]> {
  const fromDir = dirname(fromPath.replace(/\\/gu, '/'));
  const normalizedPrefix = dirPrefix.replace(/\\/gu, '/');
  const targetRelative = posix.normalize(
    posix.join(fromDir === '.' ? '' : fromDir, normalizedPrefix || '.'),
  );
  if (targetRelative.startsWith('..')) return [];
  let absDir: string;
  try {
    absDir = await resolveProjectPath(projectRoot, targetRelative === '.' ? '' : targetRelative);
  } catch {
    return [];
  }
  try {
    const dirents = await readdir(absDir, { withFileTypes: true });
    const entries: LspPathEntry[] = [];
    for (const dirent of dirents) {
      if (IGNORED_PATH_ENTRY_NAMES.has(dirent.name)) continue;
      if (dirent.isDirectory()) {
        entries.push({ name: dirent.name, kind: 'directory' });
      } else if (dirent.isFile() || dirent.isSymbolicLink()) {
        entries.push({ name: dirent.name, kind: 'file' });
      }
      if (entries.length >= MAX_PATH_ENTRIES) break;
    }
    return entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  } catch {
    return [];
  }
}
