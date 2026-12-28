/**
 * @file 提供工作区源码文件的带元数据读取与乐观锁原子保存能力。
 * @implementation 复用 resolveProjectPath 路径安全护栏，拒绝越界/敏感目录/符号链接逃逸，执行双阶段 lstat expectedMtimeMs 冲突检测（409 FILE_CONFLICT）、文件权限保留与同目录临时文件原子 rename 写盘。
 * @updated 2026-12-20T08:21:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, stat, unlink } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import type { SaveProjectFileResponse } from '#shared/lsp/index.js';
import { resolveProjectPath, resolveProjectReadTarget } from '#server/infra/attachments/files.js';
import { openReadOnly } from '#server/infra/platform/fs-safe.js';
import { renameWithRetry } from '#server/infra/platform/fs-safe.js';

export const MAX_EDITABLE_FILE_BYTES = 2 * 1024 * 1024;

export interface ProjectFileWithMeta {
  readonly path: string;
  readonly text: string;
  readonly mtimeMs: number;
  readonly byteSize: number;
  readonly readOnly?: boolean;
}

export interface ProjectFileRawWithMeta {
  readonly path: string;
  readonly bytes: Buffer;
  readonly mtimeMs: number;
  readonly byteSize: number;
  readonly readOnly?: boolean;
}

interface TargetFileSnapshot {
  readonly mtimeMs: number | null;
  readonly mode: number | null;
}

async function inspectTargetFile(absolutePath: string): Promise<TargetFileSnapshot> {
  try {
    const info = await lstat(absolutePath);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new AppError('INVALID_INPUT', '只能保存普通文本文件。', 400);
    }
    if (info.nlink > 1) {
      throw new AppError('INVALID_INPUT', '禁止写入多硬链接文件。', 403);
    }
    return { mtimeMs: info.mtimeMs, mode: info.mode };
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isErrnoException(error) && error.code === 'ENOENT') {
      return { mtimeMs: null, mode: null };
    }
    throw new AppError('FILE_UNAVAILABLE', '无法读取目标文件状态。', 409);
  }
}

function assertMtimeMatches(existingMtimeMs: number | null, expectedMtimeMs?: number): void {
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
}

const UTF8_FATAL_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function stripUtf8Bom(data: Buffer): Buffer {
  return data.length >= 3 && data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf
    ? data.subarray(3)
    : data;
}

async function readValidatedProjectFile(
  projectRoot: string,
  relativePath: string,
  decodeText: boolean,
): Promise<{
  readonly path: string;
  readonly bytes: Buffer;
  readonly text?: string;
  readonly mtimeMs: number;
  readonly byteSize: number;
  readonly readOnly?: boolean;
}> {
  const { openPath, normalizedRelative, isReadOnlyDep } = await resolveProjectReadTarget(
    projectRoot,
    relativePath,
    { allowReadOnlyDependencies: true },
  );
  const handle = await openReadOnly(openPath, { noFollow: true, nonBlock: false });
  try {
    const info = await handle.stat();
    if (info.size > MAX_EDITABLE_FILE_BYTES) {
      throw new AppError(
        'FILE_TOO_LARGE',
        `文件大小为 ${info.size} 字节，超过 ${Math.round(MAX_EDITABLE_FILE_BYTES / 1024)} KiB 文本限制。`,
        413,
      );
    }
    if (!info.isFile() || (!isReadOnlyDep && info.nlink !== 1)) {
      throw new AppError('PATH_DENIED', '文件状态已改变。', 409);
    }
    const data = await handle.readFile();
    if (data.length > MAX_EDITABLE_FILE_BYTES) {
      throw new AppError(
        'FILE_TOO_LARGE',
        `文件大小为 ${data.length} 字节，超过 ${Math.round(MAX_EDITABLE_FILE_BYTES / 1024)} KiB 文本限制。`,
        413,
      );
    }
    if (data.includes(0)) {
      throw new AppError(
        'BINARY_FILE',
        `二进制文件，大小 ${data.length} 字节。当前工具仅处理 UTF-8 文本。`,
      );
    }
    let text: string | undefined;
    try {
      const decoded = UTF8_FATAL_DECODER.decode(data);
      if (decodeText) text = decoded;
    } catch {
      throw new AppError(
        'UNSUPPORTED_ENCODING',
        `文件大小 ${data.length} 字节，编码并非有效 UTF-8。`,
      );
    }
    return {
      path: normalizedRelative,
      bytes: stripUtf8Bom(data),
      ...(text !== undefined ? { text } : {}),
      mtimeMs: info.mtimeMs,
      byteSize: data.length,
      ...(isReadOnlyDep ? { readOnly: true } : {}),
    };
  } finally {
    await handle.close();
  }
}

export async function readProjectFileRawWithMeta(
  projectRoot: string,
  relativePath: string,
): Promise<ProjectFileRawWithMeta> {
  const result = await readValidatedProjectFile(projectRoot, relativePath, false);
  return {
    path: result.path,
    bytes: result.bytes,
    mtimeMs: result.mtimeMs,
    byteSize: result.byteSize,
    ...(result.readOnly ? { readOnly: true } : {}),
  };
}

export async function readProjectFileWithMeta(
  projectRoot: string,
  relativePath: string,
): Promise<ProjectFileWithMeta> {
  const result = await readValidatedProjectFile(projectRoot, relativePath, true);
  return {
    path: result.path,
    text: result.text ?? '',
    mtimeMs: result.mtimeMs,
    byteSize: result.byteSize,
    ...(result.readOnly ? { readOnly: true } : {}),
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
  const initialSnapshot = await inspectTargetFile(absolutePath);
  assertMtimeMatches(initialSnapshot.mtimeMs, expectedMtimeMs);

  const parentDir = dirname(absolutePath);
  await mkdir(parentDir, { recursive: true });
  // Re-verify target path after ensuring parent directories exist.
  await resolveProjectPath(projectRoot, relativePath, { create: true });

  const tempPath = join(parentDir, `.atelier-save-${process.pid}-${randomUUID()}.tmp`);
  try {
    const handle = await open(tempPath, 'wx', 0o644);
    try {
      await handle.writeFile(content, 'utf8');
      if (process.platform !== 'win32' && initialSnapshot.mode !== null) {
        await handle.chmod(initialSnapshot.mode & 0o777);
      }
      await handle.sync();
    } finally {
      await handle.close();
    }

    // Re-check target immediately prior to atomic rename (also enforces symlink/hardlink checks on force save).
    const latestSnapshot = await inspectTargetFile(absolutePath);
    if (expectedMtimeMs !== undefined) {
      assertMtimeMatches(latestSnapshot.mtimeMs, expectedMtimeMs);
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
