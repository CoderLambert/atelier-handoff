/**
 * @file 实现 Tier 2 受信宿主插件的隔离持久化数据目录适配器（PluginHostPluginDataPort）。
 * @implementation 将每个 (pluginId, projectId) 锁定至 $ATELIER_DATA_DIR/plugin-data 独立子目录，实施防路径穿越与防符号链接逃逸校验、单插件异步写锁与 fail-closed 配额核算、mkdir 后真实路径复检、O_NOFOLLOW 原子落盘与带重试的卸载清理。
 * @updated 2026-12-26T07:25:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, lstat, mkdir, open, readdir, rm, stat, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import { renameWithRetry } from '#server/infra/platform/fs-safe.js';
import { canonicalPathAsync, isPathInside } from '#server/infra/platform/path.js';
import {
  DEFAULT_PLUGIN_DATA_QUOTA_BYTES,
  ensurePluginDataScopeDir,
  resolvePluginDataRoot,
} from '../external/plugin-data-paths.js';
import type { PluginDataDirEntry, PluginDataInfo, PluginHostPluginDataPort } from './types.js';
import { catchMissingFile } from '#shared/utils/async.js';

const MAX_PLUGIN_DATA_SINGLE_FILE_BYTES = 64 * 1024 * 1024;
const MAX_WALK_ENTRIES = 10_000;

function assertValidRelativePath(rawPath: string, allowEmpty = false): string {
  const normalized = rawPath.replace(/\\/g, '/').trim();
  if (!normalized) {
    if (allowEmpty) return '';
    throw new AppError('INVALID_INPUT', '相对路径不能为空。', 400);
  }
  if (
    normalized.includes('\0') ||
    normalized.startsWith('/') ||
    isAbsolute(normalized) ||
    /^[a-zA-Z]:/u.test(normalized)
  ) {
    throw new AppError('PATH_DENIED', '禁止访问插件数据目录之外的路径。', 403);
  }
  const segments = normalized.split('/').filter(Boolean);
  if (segments.some((seg) => seg === '.' || seg === '..')) {
    throw new AppError('PATH_DENIED', '路径不得包含 "." 或 ".." 越权片段。', 403);
  }
  return segments.join('/');
}

async function assertNoSymlinkAlongPath(rootDir: string, relativePath: string): Promise<void> {
  if (!relativePath) return;
  let cursor = rootDir;
  for (const segment of relativePath.split('/')) {
    cursor = join(cursor, segment);
    try {
      const info = await lstat(cursor);
      if (info.isSymbolicLink()) {
        throw new AppError('PATH_DENIED', '插件数据目录禁止读取或写入符号链接。', 403);
      }
    } catch (error) {
      if (isErrnoException(error) && error.code === 'ENOENT') {
        return;
      }
      throw error;
    }
  }
}

async function resolveSafeTargetPath(
  scopeDir: string,
  relativePath: string,
  allowEmpty = false,
): Promise<string> {
  const cleanRel = assertValidRelativePath(relativePath, allowEmpty);
  await assertNoSymlinkAlongPath(scopeDir, cleanRel);
  const candidate = cleanRel ? resolve(scopeDir, cleanRel) : resolve(scopeDir);
  const [canonicalScope, canonicalTarget] = await Promise.all([
    canonicalPathAsync(scopeDir),
    canonicalPathAsync(candidate),
  ]);
  if (canonicalTarget !== canonicalScope && !isPathInside(canonicalScope, canonicalTarget)) {
    throw new AppError('PATH_DENIED', '目标路径超出插件隔离数据目录边界。', 403);
  }
  return candidate;
}

async function computeDirectoryUsageBytes(rootDir: string): Promise<number> {
  let total = 0;
  let visited = 0;
  const queue = [rootDir];
  while (queue.length > 0) {
    const current = queue.pop();
    if (!current) continue;
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch (error) {
      if (isErrnoException(error) && error.code === 'ENOENT') continue;
      throw error;
    }
    for (const entry of entries) {
      visited += 1;
      if (visited > MAX_WALK_ENTRIES) {
        throw new AppError(
          'PLUGIN_DATA_QUOTA_EXCEEDED',
          `插件数据目录条目数超出安全上限（${MAX_WALK_ENTRIES}），已拒绝操作。`,
          413,
        );
      }
      const fullPath = join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        queue.push(fullPath);
      } else if (entry.isFile()) {
        const st = await stat(fullPath).catch(catchMissingFile(null));
        if (st) total += st.size;
      }
    }
  }
  return total;
}

async function atomicWritePluginDataFile(
  scopeDir: string,
  targetPath: string,
  payload: Buffer,
): Promise<void> {
  const dir = dirname(targetPath);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const [canonicalScope, canonicalDir] = await Promise.all([
    canonicalPathAsync(scopeDir),
    canonicalPathAsync(dir),
  ]);
  if (canonicalDir !== canonicalScope && !isPathInside(canonicalScope, canonicalDir)) {
    throw new AppError('PATH_DENIED', '写入目标目录超出插件隔离数据目录边界。', 403);
  }
  const tmpPath = join(canonicalDir, `.atelier-pdata-tmp-${process.pid}-${randomUUID()}`);
  const flags =
    constants.O_CREAT |
    constants.O_EXCL |
    constants.O_WRONLY |
    (typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0);
  const handle = await open(tmpPath, flags, 0o600);
  try {
    await handle.writeFile(payload);
    await handle.sync().catch(() => undefined);
    await handle.close();
    await chmod(tmpPath, 0o600).catch(() => undefined);
    await renameWithRetry(tmpPath, targetPath);
  } catch (error) {
    await handle.close().catch(() => undefined);
    await unlink(tmpPath).catch(() => undefined);
    throw error;
  }
}

export function createPluginHostPluginDataAdapter(options: {
  dataDir: string;
  quotaBytes?: number;
}): PluginHostPluginDataPort {
  const { dataDir } = options;
  const quotaBytes = options.quotaBytes ?? DEFAULT_PLUGIN_DATA_QUOTA_BYTES;
  const pluginLocks = new Map<string, Promise<void>>();

  async function withPluginLock<T>(pluginId: string, work: () => Promise<T>): Promise<T> {
    const previous = pluginLocks.get(pluginId) ?? Promise.resolve();
    let releaseLock!: () => void;
    const current = new Promise<void>((resolveLock) => {
      releaseLock = resolveLock;
    });
    const chained = previous.then(() => current);
    pluginLocks.set(pluginId, chained);
    await previous;
    try {
      return await work();
    } finally {
      releaseLock();
      if (pluginLocks.get(pluginId) === chained) {
        pluginLocks.delete(pluginId);
      }
    }
  }

  return {
    async getInfo(pluginId: string, projectId: string | null): Promise<PluginDataInfo> {
      const dirs = await ensurePluginDataScopeDir(dataDir, pluginId, projectId);
      const usageBytes = await computeDirectoryUsageBytes(dirs.pluginRoot);
      return {
        dataDir: dirs.dataDir,
        globalDataDir: dirs.globalDataDir,
        quotaBytes,
        usageBytes,
      };
    },

    async readFile(
      pluginId: string,
      projectId: string | null,
      relativePath: string,
    ): Promise<string> {
      const dirs = await ensurePluginDataScopeDir(dataDir, pluginId, projectId);
      const target = await resolveSafeTargetPath(dirs.dataDir, relativePath, false);
      const flags =
        constants.O_RDONLY | (typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0);
      let handle;
      try {
        handle = await open(target, flags);
      } catch (error) {
        if (isErrnoException(error) && error.code === 'ENOENT') {
          throw new AppError('NOT_FOUND', `插件数据文件不存在：「${relativePath}」。`, 404);
        }
        if (isErrnoException(error) && error.code === 'ELOOP') {
          throw new AppError('PATH_DENIED', '插件数据目录禁止读取或写入符号链接。', 403);
        }
        throw error;
      }
      try {
        const info = await handle.stat();
        if (!info.isFile()) {
          throw new AppError('INVALID_INPUT', `目标路径不是文件：「${relativePath}」。`, 400);
        }
        if (info.size > MAX_PLUGIN_DATA_SINGLE_FILE_BYTES) {
          throw new AppError('PLUGIN_DATA_TOO_LARGE', '单个插件数据文件超出读取大小上限。', 413);
        }
        return await handle.readFile({ encoding: 'utf8' });
      } finally {
        await handle.close().catch(() => undefined);
      }
    },

    async writeFileAtomic(
      pluginId: string,
      projectId: string | null,
      relativePath: string,
      content: string,
    ): Promise<{ bytesWritten: number }> {
      const payload = Buffer.from(content, 'utf8');
      if (payload.byteLength > MAX_PLUGIN_DATA_SINGLE_FILE_BYTES) {
        throw new AppError('PLUGIN_DATA_TOO_LARGE', '单次写入内容超出插件数据文件上限。', 413);
      }
      return withPluginLock(pluginId, async () => {
        const dirs = await ensurePluginDataScopeDir(dataDir, pluginId, projectId);
        const target = await resolveSafeTargetPath(dirs.dataDir, relativePath, false);
        const existingSize = await stat(target)
          .then((s) => (s.isFile() ? s.size : 0))
          .catch(() => 0);
        const currentUsage = await computeDirectoryUsageBytes(dirs.pluginRoot);
        const projectedUsage = Math.max(0, currentUsage - existingSize) + payload.byteLength;
        if (projectedUsage > quotaBytes) {
          throw new AppError(
            'PLUGIN_DATA_QUOTA_EXCEEDED',
            `插件数据目录空间将超出配额上限（${Math.floor(quotaBytes / (1024 * 1024))} MiB）。`,
            413,
          );
        }
        await atomicWritePluginDataFile(dirs.dataDir, target, payload);
        return { bytesWritten: payload.byteLength };
      });
    },

    async deleteFile(
      pluginId: string,
      projectId: string | null,
      relativePath: string,
    ): Promise<{ deleted: boolean }> {
      return withPluginLock(pluginId, async () => {
        const dirs = await ensurePluginDataScopeDir(dataDir, pluginId, projectId);
        const target = await resolveSafeTargetPath(dirs.dataDir, relativePath, false);
        try {
          await unlink(target);
          return { deleted: true };
        } catch (error) {
          if (isErrnoException(error) && error.code === 'ENOENT') {
            return { deleted: false };
          }
          throw error;
        }
      });
    },

    async listFiles(
      pluginId: string,
      projectId: string | null,
      relativePath?: string,
    ): Promise<PluginDataDirEntry[]> {
      const dirs = await ensurePluginDataScopeDir(dataDir, pluginId, projectId);
      const target = await resolveSafeTargetPath(dirs.dataDir, relativePath ?? '', true);
      let entries;
      try {
        entries = await readdir(target, { withFileTypes: true });
      } catch (error) {
        if (isErrnoException(error) && error.code === 'ENOENT') {
          return [];
        }
        throw error;
      }
      const results: PluginDataDirEntry[] = [];
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const fullPath = join(target, entry.name);
        const st = await stat(fullPath).catch(catchMissingFile(null));
        results.push({
          name: entry.name,
          isFile: entry.isFile(),
          isDirectory: entry.isDirectory(),
          size: st && entry.isFile() ? st.size : 0,
        });
      }
      results.sort((a, b) => a.name.localeCompare(b.name));
      return results;
    },

    async clearPlugin(pluginId: string): Promise<void> {
      await withPluginLock(pluginId, async () => {
        const root = resolvePluginDataRoot(dataDir, pluginId);
        await rm(root, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 80,
        });
      });
    },
  };
}
