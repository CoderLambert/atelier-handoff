/**
 * @file 宿主插件文件系统能力适配器（PluginHostFsPort）。
 * @implementation 实现项目范围内的安全读写、目录枚举、ripgrep/git/并发遍历文件检索、chokidar 文件监听、原子写入、受保护复制/重命名/删除及审计回调，严格守卫敏感路径与 dataDir 边界。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, rm, rmdir, unlink } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { watch as chokidarWatch, type FSWatcher } from 'chokidar';
import { AppError, isErrnoException } from '#shared/errors.js';
import {
  isSensitiveProjectParts,
  resolveProjectPath,
  resolveProjectReadTarget,
} from '#server/infra/attachments/files.js';
import { openReadOnly, renameWithRetry } from '#server/infra/platform/fs-safe.js';
import { isPathInside } from '#server/infra/platform/path.js';
import type {
  PluginFsDirEntry,
  PluginFsListFilesOptions,
  PluginFsListFilesResult,
  PluginFsSearchOptions,
  PluginFsSearchResult,
  PluginFsStatResult,
  PluginFsWatchEvent,
  PluginFsWatchHandle,
  PluginHostFsPort,
  PluginResourceScope,
} from '#server/modules/plugins/index.js';
import { runRipgrepListFiles, runRipgrepSearch } from '../ripgrep-search.js';
import {
  assertSafeRecursiveDeleteTree,
  createDataDirGuards,
  launchFileManagerReveal,
  MAX_PLUGIN_FS_READ_BYTES,
  MAX_PLUGIN_WATCHERS_PER_PLUGIN,
} from './fs-helpers.js';
import {
  assertNonRootPath,
  assertNotTopLevelClaudeDir,
  atomicWriteNoFollow,
  matchesResourceScope,
  resolveProjectRoot,
  type PluginHostFsAuditEntry,
  type PluginHostProjectLookup,
} from './shared.js';

const execFileAsync = promisify(execFile);

export function createPluginHostFsAdapter(options: {
  projects: PluginHostProjectLookup;
  dataDir: string;
  onAudit?: (entry: PluginHostFsAuditEntry) => void;
}): PluginHostFsPort {
  const { projects, dataDir, onAudit } = options;
  const { assertNotInDataDir, assertTargetDoesNotContainDataDir } = createDataDirGuards(dataDir);
  const watchersByPlugin = new Map<string, Set<{ projectId: string; watcher: FSWatcher }>>();

  return {
    async readFile(projectId: string, relativePath: string): Promise<string> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const { openPath } = await resolveProjectReadTarget(root, relativePath, {
        allowReadOnlyDependencies: true,
      });
      const handle = await openReadOnly(openPath, { noFollow: true });
      try {
        const info = await handle.stat();
        if (!info.isFile()) {
          throw new AppError('INVALID_INPUT', '请选择普通文件。', 400);
        }
        if (info.size > MAX_PLUGIN_FS_READ_BYTES) {
          throw new AppError(
            'FILE_TOO_LARGE',
            `文件大小超过插件单次读取上限（${MAX_PLUGIN_FS_READ_BYTES} 字节）。`,
            413,
          );
        }
        const bytes = await handle.readFile();
        return bytes.toString('utf8');
      } finally {
        await handle.close();
      }
    },

    async readdir(projectId: string, relativePath = ''): Promise<PluginFsDirEntry[]> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, { directory: true });
      const baseRel = relative(root, target);
      const baseParts = baseRel ? baseRel.split(sep).filter(Boolean) : [];
      const entries = await readdir(target, { withFileTypes: true });
      const results: PluginFsDirEntry[] = [];
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        if (
          isSensitiveProjectParts([...baseParts, entry.name], { directory: entry.isDirectory() })
        ) {
          continue;
        }
        if (!entry.isFile() && !entry.isDirectory()) continue;
        results.push({
          name: entry.name,
          isFile: entry.isFile(),
          isDirectory: entry.isDirectory(),
        });
      }
      return results.sort((a, b) => a.name.localeCompare(b.name));
    },

    async stat(projectId: string, relativePath: string): Promise<PluginFsStatResult> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const { openPath } = await resolveProjectReadTarget(root, relativePath, {
        anyType: true,
        allowReadOnlyDependencies: true,
      });
      const info = await lstat(openPath);
      return {
        isFile: info.isFile(),
        isDirectory: info.isDirectory(),
        size: info.size,
        mtimeMs: info.mtimeMs,
      };
    },

    async reveal(projectId: string, relativePath = ''): Promise<void> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const trimmed = relativePath.trim();
      let targetPath = root;
      let isDirectory = true;
      if (trimmed) {
        const { openPath } = await resolveProjectReadTarget(root, trimmed, {
          anyType: true,
          allowReadOnlyDependencies: false,
        });
        const info = await lstat(openPath);
        targetPath = openPath;
        isDirectory = info.isDirectory();
      }
      await launchFileManagerReveal(targetPath, isDirectory);
    },

    async search(
      projectId: string,
      searchOptions: PluginFsSearchOptions,
    ): Promise<PluginFsSearchResult | null> {
      const { root } = await resolveProjectRoot(projects, projectId);
      return runRipgrepSearch({
        projectRoot: root,
        query: searchOptions.query,
        caseSensitive: searchOptions.caseSensitive,
        regex: searchOptions.regex,
        wholeWord: searchOptions.wholeWord,
        include: searchOptions.include,
        exclude: searchOptions.exclude,
        maxMatches: searchOptions.maxMatches,
        isPathAllowed: (relPath) =>
          !isSensitiveProjectParts(relPath.split('/').filter(Boolean), { directory: false }),
      });
    },

    async listAllFiles(
      projectId: string,
      listOptions?: PluginFsListFilesOptions,
    ): Promise<PluginFsListFilesResult> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const maxFiles = Math.max(1, Math.min(20_000, Math.floor(listOptions?.maxFiles ?? 5_000)));
      const isAllowed = (relPath: string) =>
        !isSensitiveProjectParts(relPath.split('/').filter(Boolean), { directory: false });

      // 1. Primary: ripgrep --files (native, respects .gitignore, ~15-40ms).
      const rgResult = await runRipgrepListFiles({
        projectRoot: root,
        maxFiles,
        isPathAllowed: isAllowed,
      });
      if (rgResult) return rgResult;

      // 2. Fallback: git ls-files --cached --others --exclude-standard (respects .gitignore).
      try {
        const { stdout } = await execFileAsync(
          'git',
          ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
          { cwd: root, maxBuffer: 8 * 1024 * 1024, timeout: 5_000, windowsHide: true },
        );
        const files: string[] = [];
        let truncated = false;
        for (const rawEntry of stdout.split('\0')) {
          const entry = rawEntry.trim();
          if (!entry) continue;
          const relPosix = entry.split(sep).join('/');
          if (!isAllowed(relPosix)) continue;
          if (files.length >= maxFiles) {
            truncated = true;
            break;
          }
          files.push(relPosix);
        }
        return { files, truncated, engine: 'git' };
      } catch {
        // Not a git repo or git unavailable -> parallel host-side walk.
      }

      // 3. Last resort: bounded-concurrency host-side readdir (zero per-dir IPC overhead).
      const files: string[] = [];
      let truncated = false;
      const queue: Array<{ absDir: string; relDir: string; depth: number }> = [
        { absDir: root, relDir: '', depth: 0 },
      ];
      const MAX_DEPTH = 14;
      const CONCURRENCY = 16;

      while (queue.length > 0 && !truncated) {
        const batch = queue.splice(0, CONCURRENCY);
        const settled = await Promise.all(
          batch.map(async (item) => {
            try {
              const entries = await readdir(item.absDir, { withFileTypes: true });
              return { item, entries };
            } catch {
              return { item, entries: [] };
            }
          }),
        );
        for (const { item, entries } of settled) {
          if (truncated) break;
          for (const entry of entries) {
            if (entry.isSymbolicLink()) continue;
            const relPosix = item.relDir ? `${item.relDir}/${entry.name}` : entry.name;
            const parts = relPosix.split('/').filter(Boolean);
            if (isSensitiveProjectParts(parts, { directory: entry.isDirectory() })) continue;
            if (entry.isDirectory()) {
              if (item.depth < MAX_DEPTH) {
                queue.push({
                  absDir: join(item.absDir, entry.name),
                  relDir: relPosix,
                  depth: item.depth + 1,
                });
              }
            } else if (entry.isFile()) {
              if (files.length >= maxFiles) {
                truncated = true;
                break;
              }
              files.push(relPosix);
            }
          }
        }
      }
      if (!truncated && queue.length > 0 && files.length >= maxFiles) {
        truncated = true;
      }
      return { files, truncated, engine: 'walk' };
    },

    async watch(
      pluginId: string,
      projectId: string,
      relativePath: string,
      onEvent: (event: PluginFsWatchEvent) => void,
    ): Promise<PluginFsWatchHandle> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, { anyType: true });
      const targetInfo = await lstat(target);
      const targetIsFile = targetInfo.isFile();

      let bucket = watchersByPlugin.get(pluginId);
      if (!bucket) {
        bucket = new Set();
        watchersByPlugin.set(pluginId, bucket);
      }
      if (bucket.size >= MAX_PLUGIN_WATCHERS_PER_PLUGIN) {
        throw new AppError(
          'PLUGIN_WATCHER_LIMIT',
          `插件「${pluginId}」已达到文件监听句柄上限（${MAX_PLUGIN_WATCHERS_PER_PLUGIN}）。`,
          429,
        );
      }

      // Reuse chokidar@4 to handle cross-platform atomic save-and-rename without losing inodes.
      const watcher = chokidarWatch(target, {
        persistent: false,
        followSymlinks: false,
        ignoreInitial: true,
        depth: 0,
        atomic: 120,
        awaitWriteFinish: { stabilityThreshold: 60, pollInterval: 20 },
        ignored: (candidatePath) => {
          if (candidatePath === target) return false;
          const relCandidate = relative(root, candidatePath);
          const candidateParts = relCandidate.split(sep).filter(Boolean);
          return (
            candidateParts.includes('.git') ||
            candidateParts.includes('node_modules') ||
            isSensitiveProjectParts(candidateParts)
          );
        },
      });

      const emitIfAllowed = (changedPath: string, eventType: 'change' | 'rename') => {
        const changedAbs = targetIsFile ? target : resolve(changedPath);
        const rel = relative(root, changedAbs);
        if (!isPathInside(root, changedAbs)) return;
        const parts = rel.split(sep).filter(Boolean);
        if (parts.length === 0 || isSensitiveProjectParts(parts)) return;
        onEvent({ eventType, path: parts.join('/') });
      };

      watcher.on('change', (changedPath) => emitIfAllowed(changedPath, 'change'));
      watcher.on('add', (changedPath) => emitIfAllowed(changedPath, 'rename'));
      watcher.on('unlink', (changedPath) => emitIfAllowed(changedPath, 'rename'));

      const entry = { projectId, watcher };
      bucket.add(entry);

      let closed = false;
      const cleanup = () => {
        if (closed) return;
        closed = true;
        void watcher.close();
        bucket?.delete(entry);
        if (bucket && bucket.size === 0 && watchersByPlugin.get(pluginId) === bucket) {
          watchersByPlugin.delete(pluginId);
        }
      };

      watcher.on('error', () => {
        cleanup();
      });

      return { close: cleanup };
    },

    async writeFile(
      pluginId: string,
      projectId: string,
      relativePath: string,
      content: string,
    ): Promise<{ bytesWritten: number }> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, { create: true });
      await assertNotInDataDir(target);
      const parentRel = relative(root, dirname(target));
      if (parentRel) {
        await resolveProjectPath(root, parentRel, { directory: true });
      }
      const bytes = Buffer.from(content, 'utf8');
      if (bytes.length > MAX_PLUGIN_FS_READ_BYTES) {
        throw new AppError(
          'FILE_TOO_LARGE',
          `写入内容超过单文件大小上限（${MAX_PLUGIN_FS_READ_BYTES} 字节）。`,
          413,
        );
      }
      await atomicWriteNoFollow(target, bytes);
      onAudit?.({
        pluginId,
        projectId,
        operation: 'writeFile',
        path: relative(root, target),
        bytesWritten: bytes.length,
      });
      return { bytesWritten: bytes.length };
    },

    async mkdir(pluginId: string, projectId: string, relativePath: string): Promise<void> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, {
        directory: true,
        create: true,
      });
      const rel = assertNonRootPath(root, target);
      await assertNotInDataDir(target);
      await mkdir(target, { recursive: true });
      onAudit?.({
        pluginId,
        projectId,
        operation: 'mkdir',
        path: rel,
      });
    },

    async rename(
      pluginId: string,
      projectId: string,
      fromPath: string,
      toPath: string,
    ): Promise<void> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const source = await resolveProjectPath(root, fromPath, { anyType: true });
      const target = await resolveProjectPath(root, toPath, { anyType: true, create: true });
      const sourceRel = assertNonRootPath(root, source);
      const targetRel = assertNonRootPath(root, target);
      assertNotTopLevelClaudeDir(sourceRel);
      assertNotTopLevelClaudeDir(targetRel);
      const targetParentRel = relative(root, dirname(target));
      if (targetParentRel) {
        await resolveProjectPath(root, targetParentRel, { directory: true });
      }
      await assertNotInDataDir(source);
      await assertNotInDataDir(target);
      await assertTargetDoesNotContainDataDir(source);
      await assertTargetDoesNotContainDataDir(target);
      await renameWithRetry(source, target);
      onAudit?.({
        pluginId,
        projectId,
        operation: 'rename',
        path: `${sourceRel} -> ${targetRel}`,
      });
    },

    async copy(
      pluginId: string,
      projectId: string,
      fromPath: string,
      toPath: string,
    ): Promise<{ readonly kind: 'file' | 'directory'; readonly copiedCount: number }> {
      const MAX_COPY_ENTRIES = 500;
      const MAX_COPY_DEPTH = 32;
      const MAX_COPY_BYTES = 100 * 1024 * 1024;
      const { root } = await resolveProjectRoot(projects, projectId);
      const source = await resolveProjectPath(root, fromPath, { anyType: true });
      const target = await resolveProjectPath(root, toPath, { anyType: true, create: true });
      const sourceRel = assertNonRootPath(root, source);
      const targetRel = assertNonRootPath(root, target);
      assertNotTopLevelClaudeDir(sourceRel);
      assertNotTopLevelClaudeDir(targetRel);
      if (source === target || isPathInside(source, target)) {
        throw new AppError('INVALID_INPUT', '不能将目录复制到自身或其子目录中。', 400);
      }
      const targetParentRel = relative(root, dirname(target));
      if (targetParentRel) {
        await resolveProjectPath(root, targetParentRel, { directory: true });
      }
      await assertNotInDataDir(source);
      await assertNotInDataDir(target);

      const sourceInfo = await lstat(source);
      if (sourceInfo.isSymbolicLink()) {
        throw new AppError('PATH_DENIED', '不支持复制符号链接。', 403);
      }
      let targetExists = false;
      try {
        await lstat(target);
        targetExists = true;
      } catch (err) {
        if (!isErrnoException(err) || err.code !== 'ENOENT') throw err;
      }
      if (targetExists) {
        throw new AppError('ALREADY_EXISTS', '目标路径已存在。', 409);
      }

      if (sourceInfo.isFile()) {
        if (sourceInfo.size > MAX_COPY_BYTES) {
          throw new AppError(
            'FILE_TOO_LARGE',
            `待复制文件大小超过单次复制上限（${MAX_COPY_BYTES} 字节）。`,
            413,
          );
        }
        await copyFile(source, target, constants.COPYFILE_EXCL);
        onAudit?.({
          pluginId,
          projectId,
          operation: 'copy',
          path: `${sourceRel} -> ${targetRel}`,
        });
        return { kind: 'file', copiedCount: 1 };
      }

      if (!sourceInfo.isDirectory()) {
        throw new AppError('INVALID_INPUT', '仅支持复制普通文件或目录。', 400);
      }

      // Pre-scan entire tree before mutating disk so limits & security violations fail atomically.
      const dirsToCreate: string[] = [];
      const filesToCopy: Array<{ readonly src: string; readonly dst: string }> = [];
      const stack: Array<{
        readonly srcDir: string;
        readonly dstDir: string;
        readonly depth: number;
      }> = [{ srcDir: source, dstDir: target, depth: 0 }];
      let scannedEntries = 0;
      let scannedBytes = 0;

      while (stack.length > 0) {
        const current = stack.pop();
        if (!current) continue;
        if (current.depth > MAX_COPY_DEPTH) {
          throw new AppError('PATH_DENIED', '目录层级过深，已拒绝复制。', 400);
        }
        const entries = await readdir(current.srcDir, { withFileTypes: true });
        for (const entry of entries) {
          scannedEntries += 1;
          if (scannedEntries > MAX_COPY_ENTRIES) {
            throw new AppError(
              'INVALID_INPUT',
              `目录内条目数超过单次复制上限（最多 ${MAX_COPY_ENTRIES} 项）。`,
              413,
            );
          }
          const srcChild = join(current.srcDir, entry.name);
          const dstChild = join(current.dstDir, entry.name);
          const srcChildRel = relative(root, srcChild);
          const srcParts = srcChildRel ? srcChildRel.split(sep).filter(Boolean) : [];
          if (entry.isSymbolicLink()) {
            throw new AppError('PATH_DENIED', '目录内包含符号链接，已拒绝复制。', 403);
          }
          if (isSensitiveProjectParts(srcParts, { directory: entry.isDirectory() })) {
            throw new AppError('PATH_DENIED', '目录内包含受保护或敏感路径，已拒绝复制。', 403);
          }
          await assertNotInDataDir(srcChild);
          if (entry.isDirectory()) {
            dirsToCreate.push(dstChild);
            stack.push({ srcDir: srcChild, dstDir: dstChild, depth: current.depth + 1 });
          } else if (entry.isFile()) {
            const fileInfo = await lstat(srcChild);
            scannedBytes += fileInfo.size;
            if (scannedBytes > MAX_COPY_BYTES) {
              throw new AppError(
                'FILE_TOO_LARGE',
                `目录内文件总大小超过单次复制上限（${MAX_COPY_BYTES} 字节）。`,
                413,
              );
            }
            filesToCopy.push({ src: srcChild, dst: dstChild });
          }
        }
      }

      await mkdir(target);
      try {
        for (const dirPath of dirsToCreate) {
          await mkdir(dirPath);
        }
        for (const pair of filesToCopy) {
          await copyFile(pair.src, pair.dst, constants.COPYFILE_EXCL);
        }
      } catch (err) {
        await rm(target, { recursive: true, force: true }).catch(() => undefined);
        throw err;
      }

      onAudit?.({
        pluginId,
        projectId,
        operation: 'copy',
        path: `${sourceRel} -> ${targetRel}`,
      });
      return { kind: 'directory', copiedCount: filesToCopy.length };
    },

    async unlink(pluginId: string, projectId: string, relativePath: string): Promise<void> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath);
      await assertNotInDataDir(target);
      await unlink(target);
      onAudit?.({
        pluginId,
        projectId,
        operation: 'unlink',
        path: relative(root, target),
      });
    },

    async rm(
      pluginId: string,
      projectId: string,
      relativePath: string,
      rmOptions?: { readonly recursive?: boolean },
    ): Promise<void> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, { anyType: true });
      const rel = assertNonRootPath(root, target);
      assertNotTopLevelClaudeDir(rel);
      await assertNotInDataDir(target);
      await assertTargetDoesNotContainDataDir(target);
      const info = await lstat(target);
      if (info.isSymbolicLink()) {
        throw new AppError('PATH_DENIED', '禁止删除符号链接。', 403);
      }
      if (info.isFile()) {
        await unlink(target);
      } else if (info.isDirectory()) {
        if (rmOptions?.recursive) {
          await assertSafeRecursiveDeleteTree(root, target);
          await rm(target, { recursive: true, force: false });
        } else {
          try {
            await rmdir(target);
          } catch (error) {
            if (
              isErrnoException(error) &&
              (error.code === 'ENOTEMPTY' || error.code === 'EEXIST')
            ) {
              throw new AppError('DIR_NOT_EMPTY', '目录非空，需启用递归删除后再执行。', 409);
            }
            throw error;
          }
        }
      } else {
        throw new AppError('PATH_DENIED', '不支持删除特殊文件。', 403);
      }
      onAudit?.({
        pluginId,
        projectId,
        operation: 'rm',
        path: rel,
      });
    },

    closeWatchersForPlugin(pluginId: string, scope?: PluginResourceScope): void {
      const bucket = watchersByPlugin.get(pluginId);
      if (!bucket) return;
      for (const entry of [...bucket]) {
        if (!matchesResourceScope(entry.projectId, scope)) continue;
        entry.watcher.close();
        bucket.delete(entry);
      }
      if (bucket.size === 0) watchersByPlugin.delete(pluginId);
    },

    closeAllWatchers(): void {
      for (const bucket of watchersByPlugin.values()) {
        for (const entry of bucket) {
          entry.watcher.close();
        }
        bucket.clear();
      }
      watchersByPlugin.clear();
    },
  };
}
