/**
 * @file 基于成熟 tar-stream 的公共 TAR / TAR.GZ / TAR.XZ 流式扫描与安全解包基础设施。
 * @implementation 使用 tar-stream 统一替代手写 512B USTAR/GNU base-256/GNU LongLink/PAX 头解析，严格保留 gunzip 与 xz -dc 外部流式解压管道、子进程退出码/stderr 校验、防 Zip-Slip/符号链接与硬链接拦截，以及条目数与字节预算上限即刻熔断。
 * @updated 2026-12-26T07:18:00-08:00
 */
import { spawn } from 'node:child_process';
import { constants as fsConstants, createReadStream } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { dirname, normalize, posix, resolve } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import tarStream, { type Header as TarHeader } from 'tar-stream';
import { AppError } from '#shared/errors.js';
import { isPathInside } from '#server/infra/platform/path.js';
import {
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_ENTRY_BYTES,
  normalizeSafeArchiveEntryPath,
  sortArchiveEntries,
  type ArchiveEntryItem,
  type ArchiveListingResult,
} from './archive-common.js';

export const MAX_TAR_DECOMPRESSED_BYTES = 512 * 1024 * 1024;
export const MAX_TAR_EXTRACT_ENTRIES = 10_000;

interface DrainableEntryStream {
  once(event: 'end', listener: () => void): unknown;
  resume(): unknown;
}

export function sanitizeArchiveEntryPath(rawPath: string, stripComponents = 0): string | null {
  const normalizedPosix = rawPath.replace(/\\/gu, '/');
  if (normalizedPosix.includes('\0')) {
    throw new AppError('INVALID_INPUT', `归档包含非法空字节路径: ${rawPath}`, 400);
  }
  if (normalizedPosix.startsWith('/') || /^[a-zA-Z]:/u.test(normalizedPosix)) {
    throw new AppError('INVALID_INPUT', `归档包含越界绝对路径: ${rawPath}`, 400);
  }
  const rawSegments = normalizedPosix.split('/').filter((s) => s.length > 0 && s !== '.');
  if (rawSegments.some((s) => s === '..')) {
    throw new AppError('INVALID_INPUT', `归档包含路径穿越条目: ${rawPath}`, 400);
  }
  const stripped = stripComponents > 0 ? rawSegments.slice(stripComponents) : rawSegments;
  if (stripped.length === 0) return null;
  const normalized = normalize(stripped.join('/')).replace(/\\/gu, '/');
  if (normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) {
    throw new AppError('INVALID_INPUT', `归档包含路径穿越条目: ${rawPath}`, 400);
  }
  return normalized;
}

function toChunkBuffer(chunk: unknown): Buffer {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (chunk instanceof Uint8Array) {
    return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  return Buffer.from(String(chunk));
}

function drainEntryStream(stream: DrainableEntryStream, next: (err?: Error | null) => void): void {
  stream.once('end', () => next());
  stream.resume();
}

function toTarError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  return new AppError('INVALID_INPUT', `Tarball 数据块不完整或已损坏: ${msg}`, 400);
}

function resolveTarEntrySize(header: TarHeader): number {
  const size = header.size;
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new AppError('INVALID_INPUT', 'Tarball 条目大小非法。', 400);
  }
  return size;
}

function resolveTarEntryMtimeMs(header: TarHeader): number {
  if (header.mtime instanceof Date && Number.isFinite(header.mtime.getTime())) {
    return header.mtime.getTime();
  }
  return 0;
}

function isTarDirectory(header: TarHeader): boolean {
  return header.type === 'directory' || header.name.endsWith('/');
}

async function writeBoundedEntryToFile(
  stream: AsyncIterable<unknown>,
  targetPath: string,
  addBytes: (delta: number) => void,
): Promise<void> {
  const openFlags =
    fsConstants.O_WRONLY |
    fsConstants.O_CREAT |
    fsConstants.O_TRUNC |
    (fsConstants.O_NOFOLLOW ?? 0);
  const handle = await open(targetPath, openFlags, 0o600);
  const out = handle.createWriteStream({ autoClose: true });
  try {
    for await (const rawChunk of stream) {
      const buf = toChunkBuffer(rawChunk);
      addBytes(buf.byteLength);
      if (!out.write(buf)) {
        await new Promise<void>((res, rej) => {
          out.once('drain', res);
          out.once('error', rej);
        });
      }
    }
    await new Promise<void>((res, rej) => {
      out.end(() => res());
      out.once('error', rej);
    });
  } catch (error) {
    out.on('error', () => {});
    out.destroy();
    await handle.close().catch(() => {});
    throw error;
  }
}

export function createBoundedTarInput(
  source: Readable,
  format: 'tar.gz' | 'tar',
  maxDecompressedBytes = MAX_TAR_DECOMPRESSED_BYTES,
): { readonly input: Readable; readonly cleanup: () => void } {
  const gunzip = format === 'tar.gz' ? createGunzip() : null;
  let totalBytes = 0;

  const cleanup = () => {
    if (gunzip) {
      source.unpipe(gunzip);
      gunzip.unpipe(limiter);
    } else {
      source.unpipe(limiter);
    }
    if (!limiter.destroyed) limiter.destroy();
    if (gunzip && !gunzip.destroyed) gunzip.destroy();
    if (!source.destroyed) source.destroy();
  };

  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      totalBytes += chunk.byteLength;
      if (totalBytes > maxDecompressedBytes) {
        const limitErr = new AppError(
          'FILE_TOO_LARGE',
          `压缩包累计解压体积超过 ${Math.max(1, Math.round(maxDecompressedBytes / (1024 * 1024)))} MiB 限制。`,
          413,
        );
        if (gunzip && !gunzip.destroyed) gunzip.destroy();
        if (!source.destroyed) source.destroy();
        callback(limitErr);
        return;
      }
      callback(null, chunk);
    },
  });

  const forwardError = (err: Error) => {
    if (!limiter.destroyed) limiter.destroy(err);
  };
  source.once('error', forwardError);
  if (gunzip) {
    gunzip.once('error', forwardError);
    source.pipe(gunzip).pipe(limiter);
  } else {
    source.pipe(limiter);
  }

  return { input: limiter, cleanup };
}

export async function scanTarStream(
  input: Readable,
  onEntry: (meta: {
    path: string;
    isDirectory: boolean;
    size: number;
    mtimeMs: number;
    body?: Buffer;
  }) => 'continue' | 'stop',
  collectTargetPath?: string,
  maxEntryBytes = MAX_ARCHIVE_ENTRY_BYTES,
): Promise<void> {
  const extract = tarStream.extract();

  await new Promise<void>((resolvePromise, rejectPromise) => {
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      input.unpipe(extract);
      if (!extract.destroyed) extract.destroy();
      if (!input.destroyed) input.destroy();
      if (err) rejectPromise(err);
      else resolvePromise();
    };

    input.once('error', (err) => finish(err instanceof Error ? err : new Error(String(err))));
    extract.once('error', (err) => finish(err instanceof Error ? err : new Error(String(err))));
    extract.once('finish', () => finish());

    extract.on('entry', (header, stream, next) => {
      if (settled) {
        stream.resume();
        next();
        return;
      }
      if (header.type === 'symlink' || header.type === 'link') {
        drainEntryStream(stream, next);
        return;
      }
      const isDirectory = isTarDirectory(header);
      const normalized = normalizeSafeArchiveEntryPath(header.name);
      if (!normalized) {
        drainEntryStream(stream, next);
        return;
      }

      let size: number;
      try {
        size = resolveTarEntrySize(header);
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)));
        return;
      }

      const meta = {
        path: normalized,
        isDirectory,
        size: isDirectory ? 0 : size,
        mtimeMs: resolveTarEntryMtimeMs(header),
      };
      const shouldCollect =
        !isDirectory && collectTargetPath !== undefined && normalized === collectTargetPath;

      if (!shouldCollect) {
        try {
          if (onEntry(meta) === 'stop') {
            finish();
            return;
          }
        } catch (err) {
          finish(err instanceof Error ? err : new Error(String(err)));
          return;
        }
        drainEntryStream(stream, next);
        return;
      }

      if (size > maxEntryBytes) {
        finish(
          new AppError(
            'FILE_TOO_LARGE',
            `压缩包条目解压体积超过 ${Math.max(1, Math.round(maxEntryBytes / (1024 * 1024)))} MiB 限制。`,
            413,
          ),
        );
        return;
      }

      const chunks: Buffer[] = [];
      let collectedBytes = 0;

      stream.on('data', (rawChunk: unknown) => {
        if (settled) return;
        const buf = toChunkBuffer(rawChunk);
        collectedBytes += buf.byteLength;
        if (collectedBytes > maxEntryBytes) {
          finish(
            new AppError(
              'FILE_TOO_LARGE',
              `压缩包条目解压体积超过 ${Math.max(1, Math.round(maxEntryBytes / (1024 * 1024)))} MiB 限制。`,
              413,
            ),
          );
          return;
        }
        chunks.push(buf);
      });
      stream.once('error', (err) => finish(err instanceof Error ? err : new Error(String(err))));
      stream.once('end', () => {
        if (settled) return;
        try {
          if (onEntry({ ...meta, body: Buffer.concat(chunks, collectedBytes) }) === 'stop') {
            finish();
            return;
          }
          next();
        } catch (err) {
          finish(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });

    input.pipe(extract);
  });
}

export async function listTarEntries(
  stream: Readable,
  format: 'tar.gz' | 'tar',
  totalSize: number,
  maxDecompressedBytes = MAX_TAR_DECOMPRESSED_BYTES,
): Promise<ArchiveListingResult> {
  const entries: ArchiveEntryItem[] = [];
  let truncated = false;
  const bounded = createBoundedTarInput(stream, format, maxDecompressedBytes);

  try {
    await scanTarStream(bounded.input, (meta) => {
      if (entries.length >= MAX_ARCHIVE_ENTRIES) {
        truncated = true;
        return 'stop';
      }
      entries.push({
        path: meta.path,
        name: posix.basename(meta.path),
        isDirectory: meta.isDirectory,
        size: meta.size,
        mtimeMs: meta.mtimeMs,
      });
      return 'continue';
    });
  } finally {
    bounded.cleanup();
  }

  return {
    format,
    totalSize,
    entryCount: entries.length,
    truncated,
    entries: sortArchiveEntries(entries),
  };
}

async function extractTarReadableStream(
  tarInput: Readable,
  destDir: string,
  stripComponents: number,
  maxExtractedBytes: number,
  onCleanup: (aborted: boolean) => void,
): Promise<number> {
  const resolvedDest = resolve(destDir);

  const extract = tarStream.extract();
  const maxStreamBytes =
    maxExtractedBytes + Math.min(Math.max(maxExtractedBytes, 512 * 1024), 16 * 1024 * 1024);
  let totalStreamBytes = 0;
  let totalExtracted = 0;
  let totalEntries = 0;
  let extractedFiles = 0;
  let aborted = false;

  const streamLimiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      totalStreamBytes += chunk.byteLength;
      if (totalStreamBytes > maxStreamBytes) {
        callback(new AppError('FILE_TOO_LARGE', '解压后归档总体积超过安全上限。', 413));
        return;
      }
      callback(null, chunk);
    },
  });

  try {
    await new Promise<void>((resolvePromise, rejectPromise) => {
      let settled = false;
      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        aborted = true;
        tarInput.unpipe(streamLimiter);
        streamLimiter.unpipe(extract);
        if (!extract.destroyed) extract.destroy();
        if (!streamLimiter.destroyed) streamLimiter.destroy();
        const allowedTarOverhead = totalEntries * 4096 + 4096;
        if (
          !(err instanceof AppError) &&
          totalStreamBytes - totalExtracted - allowedTarOverhead > maxExtractedBytes
        ) {
          rejectPromise(new AppError('FILE_TOO_LARGE', '解压后归档总体积超过安全上限。', 413));
          return;
        }
        rejectPromise(toTarError(err));
      };
      const finish = () => {
        if (settled) return;
        const allowedTarOverhead = totalEntries * 4096 + 4096;
        if (totalStreamBytes - totalExtracted - allowedTarOverhead > maxExtractedBytes) {
          fail(new AppError('FILE_TOO_LARGE', '解压后归档总体积超过安全上限。', 413));
          return;
        }
        settled = true;
        resolvePromise();
      };

      tarInput.once('error', fail);
      streamLimiter.once('error', fail);
      extract.once('error', fail);
      extract.once('finish', finish);

      extract.on('entry', (header, stream, next) => {
        if (settled) {
          stream.resume();
          next();
          return;
        }
        void (async () => {
          totalEntries += 1;
          if (totalEntries > MAX_TAR_EXTRACT_ENTRIES) {
            throw new AppError('FILE_TOO_LARGE', '归档条目总数超过安全上限。', 413);
          }
          if (header.type === 'symlink' || header.type === 'link') {
            throw new AppError(
              'INVALID_INPUT',
              `Tarball 包含不允许的链接条目: ${header.name}`,
              400,
            );
          }
          const relativeTarget = sanitizeArchiveEntryPath(header.name, stripComponents);
          if (!relativeTarget) {
            drainEntryStream(stream, next);
            return;
          }
          const targetPath = resolve(resolvedDest, relativeTarget);
          if (!isPathInside(resolvedDest, targetPath)) {
            throw new AppError('INVALID_INPUT', `Tarball 解压路径越界: ${header.name}`, 400);
          }
          if (isTarDirectory(header)) {
            await mkdir(targetPath, { recursive: true, mode: 0o700 });
            drainEntryStream(stream, next);
            return;
          }
          if (header.type === 'file' || header.type === 'contiguous-file') {
            const declaredSize = resolveTarEntrySize(header);
            if (totalExtracted + declaredSize > maxExtractedBytes) {
              throw new AppError('FILE_TOO_LARGE', '解压后归档总体积超过安全上限。', 413);
            }
            await mkdir(dirname(targetPath), { recursive: true, mode: 0o700 });
            await writeBoundedEntryToFile(stream, targetPath, (delta) => {
              totalExtracted += delta;
              if (totalExtracted > maxExtractedBytes) {
                throw new AppError('FILE_TOO_LARGE', '解压后归档总体积超过安全上限。', 413);
              }
            });
            extractedFiles += 1;
            next();
            return;
          }
          drainEntryStream(stream, next);
        })().catch(fail);
      });

      tarInput.pipe(streamLimiter).pipe(extract);
    });
  } finally {
    onCleanup(aborted);
  }

  return extractedFiles;
}

export async function extractTarGzStream(
  archivePath: string,
  destDir: string,
  stripComponents: number,
  maxExtractedBytes: number,
): Promise<number> {
  await mkdir(resolve(destDir), { recursive: true, mode: 0o700 });
  const fileStream = createReadStream(archivePath);
  const gunzip = createGunzip();
  fileStream.on('error', (err) => {
    gunzip.destroy(err);
  });
  fileStream.pipe(gunzip);
  return extractTarReadableStream(gunzip, destDir, stripComponents, maxExtractedBytes, () => {
    fileStream.unpipe(gunzip);
    if (!fileStream.destroyed) fileStream.destroy();
    if (!gunzip.destroyed) gunzip.destroy();
  });
}

export async function extractTarXzStream(
  archivePath: string,
  destDir: string,
  stripComponents: number,
  maxExtractedBytes: number,
): Promise<number> {
  await mkdir(resolve(destDir), { recursive: true, mode: 0o700 });
  const child = spawn('xz', ['-dc', '--', archivePath], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderrText = '';
  child.stderr.on('data', (chunk: Buffer) => {
    if (stderrText.length < 512) stderrText += chunk.toString('utf8');
  });
  child.on('error', (err) => {
    child.stdout.destroy(
      new AppError('INVALID_INPUT', `无法调用系统 xz 解压 .tar.xz 归档: ${err.message}`, 500),
    );
  });

  let abortedByExtractor = false;
  let trailingOverflow = false;
  let trailingBytes = 0;

  const exitPromise = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolveExit) => {
      child.once('close', (code, signal) => resolveExit({ code, signal }));
    },
  );

  let count: number;
  try {
    count = await extractTarReadableStream(
      child.stdout,
      destDir,
      stripComponents,
      maxExtractedBytes,
      (aborted) => {
        if (aborted) {
          abortedByExtractor = true;
          child.stdout.destroy();
          if (!child.killed) child.kill('SIGKILL');
        } else {
          child.stdout.removeAllListeners('readable');
          child.stdout.on('error', () => {});
          child.stdout.on('data', (chunk: Buffer) => {
            trailingBytes += chunk.length;
            if (trailingBytes > maxExtractedBytes) {
              trailingOverflow = true;
              child.stdout.destroy();
              if (!child.killed) child.kill('SIGKILL');
            }
          });
          child.stdout.resume();
        }
      },
    );
  } catch (error) {
    await exitPromise;
    throw error;
  }

  const exit = await exitPromise;
  if (trailingOverflow) {
    throw new AppError(
      'FILE_TOO_LARGE',
      `Tarball 尾部压缩流超出解压体积上限（${Math.max(1, Math.round(maxExtractedBytes / 1024 / 1024))} MB）。`,
      413,
    );
  }
  if (!abortedByExtractor && exit.code !== 0) {
    throw new AppError(
      'INVALID_INPUT',
      `xz 解压 .tar.xz 归档失败 (exit=${exit.code ?? exit.signal ?? 'unknown'}): ${stderrText.trim() || '未知错误'}`,
      500,
    );
  }
  return count;
}
