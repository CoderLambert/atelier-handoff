/**
 * @file 提供工作区源码文件的带元数据读取与乐观锁原子保存能力。
 * @implementation 复用 resolveProjectPath 路径安全护栏，拒绝越界/敏感目录/符号链接逃逸，执行 expectedMtimeMs 冲突检测（409 FILE_CONFLICT）与同目录临时文件原子 rename 写盘。
 * @updated 2026-12-20T08:06:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { mkdir, open, stat, unlink } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import type { SaveProjectFileResponse } from '#shared/lsp/index.js';
import { readProjectText, resolveProjectPath } from '#server/infra/attachments/files.js';
import { renameWithRetry } from '#server/infra/platform/fs-safe.js';

export const MAX_EDITABLE_FILE_BYTES = 2 * 1024 * 1024;

export interface ProjectFileWithMeta {
  readonly path: string;
  readonly text: string;
  readonly mtimeMs: number;
}

export async function readProjectFileWithMeta(
  projectRoot: string,
  relativePath: string,
): Promise<ProjectFileWithMeta> {
  const absolutePath = await resolveProjectPath(projectRoot, relativePath);
  const [text, info] = await Promise.all([
    readProjectText(projectRoot, relativePath),
    stat(absolutePath),
  ]);
  return {
    path: relative(projectRoot, absolutePath).replace(/\\/gu, '/'),
    text,
    mtimeMs: info.mtimeMs,
  };
}

export async function saveProjectFile(options: {
  readonly projectRoot: string;
  readonly relativePath: string;
  readonly content: string;
  readonly expectedMtimeMs?: number;
}): Promise<SaveProjectFileResponse> {
  const { projectRoot, relativePath, content, expectedMtimeMs } = options;
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > MAX_EDITABLE_FILE_BYTES) {
    throw new AppError(
      'FILE_TOO_LARGE',
      `文件内容超过上限（最大 ${Math.round(MAX_EDITABLE_FILE_BYTES / (1024 * 1024))} MiB）。`,
      413,
    );
  }

  const absolutePath = await resolveProjectPath(projectRoot, relativePath, { create: true });

  let existingMtimeMs: number | null = null;
  try {
    const info = await stat(absolutePath);
    if (!info.isFile()) {
      throw new AppError('INVALID_INPUT', '只能保存普通文本文件。', 400);
    }
    existingMtimeMs = info.mtimeMs;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (!isErrnoException(error) || error.code !== 'ENOENT') {
      throw new AppError('FILE_UNAVAILABLE', '无法读取目标文件状态。', 409);
    }
  }

  if (
    expectedMtimeMs !== undefined &&
    (existingMtimeMs === null || Math.abs(existingMtimeMs - expectedMtimeMs) > 1)
  ) {
    throw new AppError(
      'FILE_CONFLICT',
      existingMtimeMs === null
        ? '目标文件在打开后已被外部删除，请重新加载或确认覆盖重建。'
        : '文件在打开后已被外部修改（例如 Agent 或其他编辑器），请重新加载或确认覆盖。',
      409,
      false,
      { currentMtimeMs: existingMtimeMs, expectedMtimeMs },
    );
  }

  const parentDir = dirname(absolutePath);
  await mkdir(parentDir, { recursive: true });
  // Re-verify target path after ensuring parent directories exist.
  await resolveProjectPath(projectRoot, relativePath, { create: true });

  const tempPath = join(parentDir, `.atelier-save-${process.pid}-${randomUUID()}.tmp`);
  try {
    const handle = await open(tempPath, 'wx', 0o644);
    try {
      await handle.writeFile(content, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(tempPath, absolutePath);
  } catch (error) {
    await unlink(tempPath).catch(() => undefined);
    if (error instanceof AppError) throw error;
    throw new AppError('FILE_WRITE_FAILED', '保存文件失败，请检查磁盘权限。', 500);
  }

  const updated = await stat(absolutePath);
  return {
    path: relative(projectRoot, absolutePath).replace(/\\/gu, '/'),
    mtimeMs: updated.mtimeMs,
    bytesWritten: bytes,
  };
}
