/**
 * @file 提供工作区源码文件的带元数据读取与乐观锁原子保存能力。
 * @implementation 复用 resolveProjectPath 路径安全护栏，拒绝越界/敏感目录/符号链接逃逸，执行双阶段 lstat expectedMtimeMs 冲突检测（409 FILE_CONFLICT）、文件权限保留与同目录临时文件原子 rename 写盘。
 * @updated 2027-01-01T16:56:40+08:00
 */
import { decodeBinaryDocument } from './binary-document.js';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, stat, unlink } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import type { SaveProjectFileResponse } from '#shared/lsp/index.js';
import { resolveProjectPath, resolveProjectReadTarget } from '#server/infra/attachments/files.js';
import { fileVersion } from '#server/infra/platform/file-version.js';
import { openReadOnly, renameWithRetry } from '#server/infra/platform/fs-safe.js';
import { catchMissingFile, settleForQueue } from '#shared/utils/async.js';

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
  readonly version?: string;
}

async function inspectTargetFile(
  absolutePath: string,
  binary = false,
): Promise<TargetFileSnapshot> {
  try {
    const info = await lstat(absolutePath);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new AppError('INVALID_INPUT', '只能保存普通文本文件。', 400);
    }
    if (binary && !(info.mode & 0o222)) throw new AppError('PATH_DENIED', '文件为只读。', 403);
    if (info.nlink > 1) {
      throw new AppError('INVALID_INPUT', '禁止写入多硬链接文件。', 403);
    }
    return { mtimeMs: info.mtimeMs, mode: info.mode, version: fileVersion(info) };
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isErrnoException(error) && error.code === 'ENOENT') {
      return { mtimeMs: null, mode: null };
    }
    throw new AppError('FILE_UNAVAILABLE', '无法读取目标文件状态。', 409);
  }
}

function assertMtimeMatches(
  existingMtimeMs: number | null,
  expectedMtimeMs?: number,
  tolerance = 1,
): void {
  if (
    expectedMtimeMs !== undefined &&
    (existingMtimeMs === null || Math.abs(existingMtimeMs - expectedMtimeMs) > tolerance)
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
      bytes: data,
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

interface SaveOptions {
  readonly projectRoot: string;
  readonly relativePath: string;
  readonly content: string;
  readonly encoding?: 'base64';
  readonly expectedMtimeMs?: number;
  readonly expectedVersion?: string;
}

const pending = new Map<string, Promise<void>>();

export async function saveProjectFile(options: SaveOptions): Promise<SaveProjectFileResponse> {
  const key = join(options.projectRoot, options.relativePath);
  const previous = pending.get(key) ?? Promise.resolve();
  const result = previous.then(() => writeProjectFile(options));
  const finished = settleForQueue(result);
  pending.set(key, finished);
  try {
    return await result;
  } finally {
    if (pending.get(key) === finished) pending.delete(key);
  }
}

async function writeProjectFile(options: SaveOptions): Promise<SaveProjectFileResponse> {
  const { projectRoot, relativePath, content, expectedMtimeMs } = options;
  const payload =
    options.encoding === 'base64'
      ? await decodeBinaryDocument(relativePath, content, expectedMtimeMs)
      : content;
  const bytes = Buffer.byteLength(payload);
  if (options.encoding !== 'base64' && bytes > MAX_EDITABLE_FILE_BYTES) {
    throw new AppError(
      'FILE_TOO_LARGE',
      `文件内容超过上限（最大 ${Math.round(MAX_EDITABLE_FILE_BYTES / (1024 * 1024))} MiB）。`,
      413,
    );
  }

  const absolutePath = await resolveProjectPath(projectRoot, relativePath, { create: true });
  const initialSnapshot = await inspectTargetFile(absolutePath, options.encoding === 'base64');
  const verifyBinaryVersion = (snapshot: TargetFileSnapshot) => {
    if (
      options.encoding === 'base64' &&
      (!options.expectedVersion || options.expectedVersion !== snapshot.version)
    ) {
      throw new AppError('FILE_CONFLICT', '文件已改变，请重新加载。', 409, false, {
        currentMtimeMs: snapshot.mtimeMs,
      });
    }
  };
  verifyBinaryVersion(initialSnapshot);
  assertMtimeMatches(initialSnapshot.mtimeMs, expectedMtimeMs, options.encoding ? 0 : 1);

  const parentDir = dirname(absolutePath);
  await mkdir(parentDir, { recursive: true });
  // Re-verify target path after ensuring parent directories exist.
  await resolveProjectPath(projectRoot, relativePath, { create: true });

  const tempPath = join(parentDir, `.atelier-save-${process.pid}-${randomUUID()}.tmp`);
  try {
    const handle = await open(tempPath, 'wx', 0o644);
    try {
      await handle.writeFile(payload);
      if (process.platform !== 'win32' && initialSnapshot.mode !== null) {
        await handle.chmod(initialSnapshot.mode & 0o777);
      }
      await handle.sync();
    } finally {
      await handle.close();
    }

    // Re-check target immediately prior to atomic rename (also enforces symlink/hardlink checks on force save).
    const latestSnapshot = await inspectTargetFile(absolutePath, options.encoding === 'base64');
    verifyBinaryVersion(latestSnapshot);
    if (expectedMtimeMs !== undefined) {
      assertMtimeMatches(latestSnapshot.mtimeMs, expectedMtimeMs, options.encoding ? 0 : 1);
    }

    await renameWithRetry(tempPath, absolutePath);
  } catch (error) {
    await unlink(tempPath).catch(catchMissingFile(undefined));
    if (error instanceof AppError) throw error;
    throw new AppError('FILE_WRITE_FAILED', '保存文件失败，请检查磁盘权限。', 500);
  }

  const updated = await stat(absolutePath);
  return {
    path: relative(projectRoot, absolutePath).replace(/\\/gu, '/'),
    mtimeMs: updated.mtimeMs,
    bytesWritten: bytes,
    ...(options.encoding ? { version: fileVersion(updated) } : {}),
  };
}
