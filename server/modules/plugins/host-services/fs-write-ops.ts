/**
 * @file 宿主插件文件系统受保护变更操作（writeFile/mkdir/rename/copy/unlink/rm）。
 * @implementation 实现原子写入、目录创建、防 dataDir 包含与 .claude 越权的 rename/copy/unlink/rm 及审计上报。
 * @updated 2027-01-01T03:05:03+08:00
 */
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, rm, rmdir, unlink } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import { isSensitiveProjectParts, resolveProjectPath } from '#server/infra/attachments/files.js';
import { renameWithRetry } from '#server/infra/platform/fs-safe.js';
import { isPathInside } from '#server/infra/platform/path.js';
import type { PluginHostFsPort } from './types.js';
import {
  assertSafeRecursiveDeleteTree,
  createDataDirGuards,
  MAX_PLUGIN_FS_READ_BYTES,
} from './fs-helpers.js';
import {
  assertNonRootPath,
  assertNotTopLevelClaudeDir,
  atomicWriteNoFollow,
  resolveProjectRoot,
  type PluginHostFsAuditEntry,
  type PluginHostProjectLookup,
} from './shared.js';

export type PluginHostFsWriteOps = Pick<
  PluginHostFsPort,
  'writeFile' | 'mkdir' | 'rename' | 'copy' | 'unlink' | 'rm'
>;

export function createPluginHostFsWriteOps(options: {
  projects: PluginHostProjectLookup;
  dataDir: string;
  onAudit?: (entry: PluginHostFsAuditEntry) => void;
}): PluginHostFsWriteOps {
  const { projects, dataDir, onAudit } = options;
  const { assertNotInDataDir, assertTargetDoesNotContainDataDir } = createDataDirGuards(dataDir);

  return {
    async writeFile(
      pluginId: string,
      projectId: string,
      relativePath: string,
      content: string,
      encoding: 'utf8' | 'base64' = 'utf8',
      createOnly = false,
    ): Promise<{ bytesWritten: number }> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, { create: true });
      await assertNotInDataDir(target);
      const parentRel = relative(root, dirname(target));
      if (parentRel) {
        await resolveProjectPath(root, parentRel, { directory: true });
      }
      const maxBytes = encoding === 'base64' ? 10 * 1024 * 1024 : MAX_PLUGIN_FS_READ_BYTES;
      const bytes =
        encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
      if (bytes.length > maxBytes) {
        throw new AppError(
          'FILE_TOO_LARGE',
          `写入内容超过单文件大小上限（${maxBytes} 字节）。`,
          413,
        );
      }
      await atomicWriteNoFollow(target, bytes, createOnly);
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
  };
}
