/**
 * @file 提供代码片段包落盘的祖先目录防 Symlink 逃逸、路径校验、原子读写与按目录串行写锁。
 * @implementation 复用 server/infra/platform/fs-safe.ts 的 readRegularFileNoFollow 与 atomicWriteRegularFileNoFollow，严格隔离用户数据根与项目 .atelier/snippets。
 * @updated 2026-12-30T15:05:00+08:00
 */
import { createHash } from 'node:crypto';
import { chmod, lstat, mkdir, readdir, realpath, unlink } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import {
  MAX_SNIPPET_PACK_FILE_BYTES,
  SAFE_PACK_ID_REGEX,
} from '#shared/editor-extensions/index.js';
import {
  atomicWriteRegularFileNoFollow,
  readRegularFileNoFollow,
} from '#server/infra/platform/fs-safe.js';

export const SNIPPET_PACK_MAX_FILE_BYTES = MAX_SNIPPET_PACK_FILE_BYTES;
export const SNIPPET_PACK_FILE_EXT = '.json';

const writeLockQueues = new Map<string, Promise<unknown>>();

export function computeSha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

export function resolveUserSnippetsDir(dataDir: string): string {
  return resolve(dataDir, 'editor-extensions', 'snippets');
}

export function resolveProjectSnippetsDir(projectRoot: string): string {
  return resolve(projectRoot, '.atelier', 'snippets');
}

export function assertValidPackFilename(packId: string): string {
  if (!SAFE_PACK_ID_REGEX.test(packId)) {
    throw new AppError('INVALID_SNIPPET_PACK_ID', `非法的代码片段包 ID：${packId}`, 400);
  }
  return `${packId}${SNIPPET_PACK_FILE_EXT}`;
}

export async function withPackWriteLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const prev = writeLockQueues.get(lockKey) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((res) => {
    release = res;
  });
  const chained = prev.then(() => current);
  writeLockQueues.set(lockKey, chained);

  await prev;
  try {
    return await task();
  } finally {
    release();
    if (writeLockQueues.get(lockKey) === chained) {
      writeLockQueues.delete(lockKey);
    }
  }
}

/**
 * Verifies every existing path segment from baseRoot down to targetPath is NOT a symlink
 * and remains strictly within realpath(baseRoot).
 */
export async function assertSafeAncestorDirsNoSymlink(
  baseRoot: string,
  targetPath: string,
): Promise<void> {
  const resolvedBase = resolve(baseRoot);
  const resolvedTarget = resolve(targetPath);
  const rel = relative(resolvedBase, resolvedTarget);
  if (rel.startsWith('..') || resolve(resolvedBase, rel) !== resolvedTarget) {
    throw new AppError('PATH_DENIED', '代码片段路径超出允许的数据根目录。', 403);
  }

  let realBase: string;
  try {
    realBase = await realpath(resolvedBase);
  } catch (error) {
    if (isErrnoException(error) && error.code === 'ENOENT') {
      return;
    }
    throw error;
  }

  const segments = rel.split(sep).filter(Boolean);
  let cursor = resolvedBase;
  for (const segment of segments) {
    cursor = join(cursor, segment);
    try {
      const info = await lstat(cursor);
      if (info.isSymbolicLink()) {
        throw new AppError('PATH_DENIED', `拒绝跟随符号链接路径：${segment}`, 403);
      }
    } catch (error) {
      if (isErrnoException(error) && error.code === 'ENOENT') {
        break;
      }
      throw error;
    }
  }

  try {
    const realTarget = await realpath(resolvedTarget);
    const realRel = relative(realBase, realTarget);
    if (realRel.startsWith('..') || resolve(realBase, realRel) !== realTarget) {
      throw new AppError('PATH_DENIED', '代码片段真实路径逃逸出受控目录。', 403);
    }
  } catch (error) {
    if (!(isErrnoException(error) && error.code === 'ENOENT')) {
      throw error;
    }
  }
}

export async function ensureSafeSnippetsDir(baseRoot: string, snippetsDir: string): Promise<void> {
  await assertSafeAncestorDirsNoSymlink(baseRoot, snippetsDir);
  const resolvedBase = resolve(baseRoot);
  const resolvedDir = resolve(snippetsDir);
  const rel = relative(resolvedBase, resolvedDir);
  const segments = rel.split(sep).filter(Boolean);

  let cursor = resolvedBase;
  await mkdir(cursor, { recursive: true, mode: 0o700 });
  for (const segment of segments) {
    cursor = join(cursor, segment);
    try {
      const info = await lstat(cursor);
      if (info.isSymbolicLink()) {
        throw new AppError('PATH_DENIED', `拒绝使用符号链接目录：${segment}`, 403);
      }
      if (!info.isDirectory()) {
        throw new AppError('PATH_DENIED', `代码片段目录被非目录文件占用：${segment}`, 403);
      }
    } catch (error) {
      if (isErrnoException(error) && error.code === 'ENOENT') {
        await mkdir(cursor, { mode: 0o700 });
        await chmod(cursor, 0o700).catch(() => undefined);
      } else {
        throw error;
      }
    }
  }
}

export async function listSafeSnippetFiles(
  baseRoot: string,
  snippetsDir: string,
): Promise<readonly { readonly packId: string; readonly filePath: string }[]> {
  await assertSafeAncestorDirsNoSymlink(baseRoot, snippetsDir);
  let entries;
  try {
    entries = await readdir(snippetsDir, { withFileTypes: true });
  } catch (error) {
    if (isErrnoException(error) && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }

  const results: { readonly packId: string; readonly filePath: string }[] = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink() || !entry.isFile()) continue;
    if (!entry.name.endsWith(SNIPPET_PACK_FILE_EXT)) continue;
    const packId = entry.name.slice(0, -SNIPPET_PACK_FILE_EXT.length);
    if (!SAFE_PACK_ID_REGEX.test(packId)) continue;
    results.push({
      packId,
      filePath: join(snippetsDir, entry.name),
    });
  }
  results.sort((a, b) => a.packId.localeCompare(b.packId));
  return results;
}

export async function readSnippetPackFileSafe(
  baseRoot: string,
  filePath: string,
): Promise<{ readonly raw: string; readonly sha256: string } | null> {
  await assertSafeAncestorDirsNoSymlink(baseRoot, filePath);
  try {
    const buf = await readRegularFileNoFollow(filePath, {
      maxBytes: SNIPPET_PACK_MAX_FILE_BYTES,
    });
    const raw = buf.toString('utf8');
    return { raw, sha256: computeSha256(buf) };
  } catch (error) {
    if (isErrnoException(error) && error.code === 'ENOENT') {
      return null;
    }
    if (isErrnoException(error) && error.code === 'ELOOP') {
      throw new AppError('PATH_DENIED', '拒绝读取符号链接代码片段文件。', 403);
    }
    if (isErrnoException(error) && error.code === 'EFBIG') {
      throw new AppError('SNIPPET_PACK_TOO_LARGE', '代码片段包文件超过 256 KiB 限制。', 413);
    }
    throw error;
  }
}

export async function writeSnippetPackFileSafe(
  baseRoot: string,
  snippetsDir: string,
  filePath: string,
  jsonContent: string,
): Promise<string> {
  const payload = Buffer.from(jsonContent, 'utf8');
  if (payload.byteLength > SNIPPET_PACK_MAX_FILE_BYTES) {
    throw new AppError('SNIPPET_PACK_TOO_LARGE', '代码片段包内容超过 256 KiB 限制。', 413);
  }
  await ensureSafeSnippetsDir(baseRoot, snippetsDir);
  await assertSafeAncestorDirsNoSymlink(baseRoot, filePath);

  try {
    const existing = await lstat(filePath);
    if (existing.isSymbolicLink() || !existing.isFile()) {
      throw new AppError('PATH_DENIED', '目标代码片段文件为符号链接或非普通文件，拒绝覆盖。', 403);
    }
  } catch (error) {
    if (!(isErrnoException(error) && error.code === 'ENOENT')) {
      throw error;
    }
  }

  await atomicWriteRegularFileNoFollow(filePath, payload, {
    mode: 0o600,
    tempPrefix: '.atelier-snippet-tmp',
  });
  return computeSha256(payload);
}

export async function deleteSnippetPackFileSafe(
  baseRoot: string,
  filePath: string,
): Promise<boolean> {
  await assertSafeAncestorDirsNoSymlink(baseRoot, filePath);
  try {
    const info = await lstat(filePath);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new AppError('PATH_DENIED', '目标代码片段文件为符号链接或非普通文件，拒绝删除。', 403);
    }
    await unlink(filePath);
    return true;
  } catch (error) {
    if (isErrnoException(error) && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}
