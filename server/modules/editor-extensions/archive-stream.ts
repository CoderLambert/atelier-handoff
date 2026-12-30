/**
 * @file 提供低内存流式下载校验与 .tar.gz / 单文件 .gz / .zip 安全流式解包能力。
 * @implementation 边读边计算 SHA-256 与字节限流（压缩上限 250 MB、解压上限 600 MB），使用 yauzl 流式解压 zip，流式解析 USTAR/PAX/LongLink tar.gz，严拒绝对路径、.. 路径穿越与软硬链接。
 * @updated 2026-12-22T04:38:00-08:00
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import yauzl from 'yauzl';
import { AppError } from '#shared/errors.js';
import { isPathInside } from '#server/infra/platform/path.js';
import { extractTarGzStream, extractTarXzStream, sanitizeArchiveEntryPath } from './tar-stream.js';
import { catchMissingFile } from '#shared/utils/async.js';

export const MAX_COMPRESSED_BYTES = 250 * 1024 * 1024;
export const MAX_EXTRACTED_BYTES = 600 * 1024 * 1024;

export type ArchiveFormat = 'tar.gz' | 'tar.xz' | 'gz' | 'zip' | 'raw';

export interface ExtractArchiveOptions {
  readonly format: ArchiveFormat;
  readonly stripComponents?: number;
  readonly singleFileName?: string;
  readonly maxExtractedBytes?: number;
}

export { sanitizeArchiveEntryPath };

export async function downloadStreamToFileWithSha256(
  stream: Readable,
  destPath: string,
  options: {
    readonly expectedSha256: string;
    readonly maxCompressedBytes?: number;
    readonly onProgress?: (bytesWritten: number) => void;
  },
): Promise<{ readonly bytes: number; readonly sha256: string }> {
  const maxBytes = options.maxCompressedBytes ?? MAX_COMPRESSED_BYTES;
  const expectedHex = options.expectedSha256.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/u.test(expectedHex)) {
    throw new AppError('INVALID_INPUT', '无效的 SHA-256 预期校验值。', 400);
  }

  await mkdir(dirname(destPath), { recursive: true, mode: 0o700 });
  const hash = createHash('sha256');
  let total = 0;

  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      total += chunk.length;
      if (total > maxBytes) {
        callback(
          new AppError('FILE_TOO_LARGE', `下载归档超过压缩体积上限（${maxBytes} 字节）。`, 413),
        );
        return;
      }
      hash.update(chunk);
      options.onProgress?.(total);
      callback(null, chunk);
    },
  });

  try {
    await pipeline(stream, meter, createWriteStream(destPath, { mode: 0o600 }));
  } catch (error) {
    await unlink(destPath).catch(catchMissingFile(undefined));
    throw error;
  }

  const actualHex = hash.digest('hex');
  const aBuf = Buffer.from(actualHex, 'hex');
  const bBuf = Buffer.from(expectedHex, 'hex');
  if (aBuf.length !== bBuf.length || !timingSafeEqual(aBuf, bBuf)) {
    await unlink(destPath).catch(catchMissingFile(undefined));
    throw new AppError(
      'INVALID_INPUT',
      `归档 SHA-256 完整性校验失败（预期 ${expectedHex.slice(0, 12)}…，实际 ${actualHex.slice(0, 12)}…），已拒绝安装。`,
      400,
    );
  }

  return { bytes: total, sha256: actualHex };
}

async function extractRawBinaryStream(
  archivePath: string,
  destDir: string,
  singleFileName: string,
  maxExtractedBytes: number,
): Promise<number> {
  const safeRel = sanitizeArchiveEntryPath(singleFileName, 0);
  if (!safeRel) {
    throw new AppError('INVALID_INPUT', '原始二进制缺少有效目标文件名。', 400);
  }
  const resolvedDest = resolve(destDir);
  const targetPath = resolve(resolvedDest, safeRel);
  if (!isPathInside(resolvedDest, targetPath)) {
    throw new AppError('INVALID_INPUT', `目标路径越界: ${singleFileName}`, 400);
  }
  await mkdir(dirname(targetPath), { recursive: true, mode: 0o700 });
  let total = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      total += chunk.length;
      if (total > maxExtractedBytes) {
        cb(new AppError('FILE_TOO_LARGE', '二进制体积超过安全上限。', 413));
        return;
      }
      cb(null, chunk);
    },
  });
  await pipeline(
    createReadStream(archivePath),
    limiter,
    createWriteStream(targetPath, { mode: 0o600 }),
  );
  return 1;
}

async function extractSingleGzStream(
  archivePath: string,
  destDir: string,
  singleFileName: string,
  maxExtractedBytes: number,
): Promise<number> {
  const safeRel = sanitizeArchiveEntryPath(singleFileName, 0);
  if (!safeRel) {
    throw new AppError('INVALID_INPUT', '单文件 .gz 缺少有效目标文件名。', 400);
  }
  const resolvedDest = resolve(destDir);
  const targetPath = resolve(resolvedDest, safeRel);
  if (!isPathInside(resolvedDest, targetPath)) {
    throw new AppError('INVALID_INPUT', `目标解压路径越界: ${singleFileName}`, 400);
  }
  await mkdir(dirname(targetPath), { recursive: true, mode: 0o700 });

  let total = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      total += chunk.length;
      if (total > maxExtractedBytes) {
        cb(new AppError('FILE_TOO_LARGE', '解压体积超过安全上限。', 413));
        return;
      }
      cb(null, chunk);
    },
  });

  await pipeline(
    createReadStream(archivePath),
    createGunzip(),
    limiter,
    createWriteStream(targetPath, { mode: 0o600 }),
  );
  return 1;
}

async function extractZipStream(
  archivePath: string,
  destDir: string,
  stripComponents: number,
  maxExtractedBytes: number,
): Promise<number> {
  const resolvedDest = resolve(destDir);
  await mkdir(resolvedDest, { recursive: true, mode: 0o700 });

  return new Promise<number>((resolvePromise, rejectPromise) => {
    yauzl.open(archivePath, { lazyEntries: true, decodeStrings: true }, (openErr, zipfile) => {
      if (openErr || !zipfile) {
        rejectPromise(openErr ?? new AppError('INVALID_INPUT', '无法打开 ZIP 归档。', 400));
        return;
      }

      let totalExtracted = 0;
      let extractedFiles = 0;
      let settled = false;

      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        zipfile.close();
        if (err instanceof AppError) {
          rejectPromise(err);
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        rejectPromise(new AppError('INVALID_INPUT', `ZIP 路径穿越或归档非法: ${msg}`, 400));
      };

      zipfile.on('error', fail);
      zipfile.on('end', () => {
        if (!settled) {
          settled = true;
          resolvePromise(extractedFiles);
        }
      });

      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (settled) return;
        void (async () => {
          const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;
          if (unixMode === 0o120000) {
            throw new AppError(
              'INVALID_INPUT',
              `ZIP 包含不允许的符号链接条目: ${entry.fileName}`,
              400,
            );
          }

          const isDir = entry.fileName.endsWith('/') || entry.fileName.endsWith('\\');
          const relPath = sanitizeArchiveEntryPath(entry.fileName, stripComponents);
          if (!relPath) {
            zipfile.readEntry();
            return;
          }

          const targetPath = resolve(resolvedDest, relPath);
          if (!isPathInside(resolvedDest, targetPath)) {
            throw new AppError('INVALID_INPUT', `ZIP 解压路径越界: ${entry.fileName}`, 400);
          }

          if (isDir) {
            await mkdir(targetPath, { recursive: true, mode: 0o700 });
            zipfile.readEntry();
            return;
          }

          await mkdir(dirname(targetPath), { recursive: true, mode: 0o700 });
          const readStream = await new Promise<Readable>((res, rej) => {
            zipfile.openReadStream(entry, (err, stream) => {
              if (err || !stream) rej(err ?? new Error('Failed to open zip entry stream'));
              else res(stream);
            });
          });

          const limiter = new Transform({
            transform(chunk: Buffer, _enc, cb) {
              totalExtracted += chunk.length;
              if (totalExtracted > maxExtractedBytes) {
                cb(new AppError('FILE_TOO_LARGE', 'ZIP 解压后体积超过安全上限。', 413));
                return;
              }
              cb(null, chunk);
            },
          });

          await pipeline(readStream, limiter, createWriteStream(targetPath, { mode: 0o600 }));
          extractedFiles += 1;
          zipfile.readEntry();
        })().catch(fail);
      });

      zipfile.readEntry();
    });
  });
}

export async function extractArchiveStreamSafely(
  archivePath: string,
  destDir: string,
  options: ExtractArchiveOptions,
): Promise<number> {
  const maxBytes = options.maxExtractedBytes ?? MAX_EXTRACTED_BYTES;
  const strip = options.stripComponents ?? 0;
  if (options.format === 'tar.gz') {
    return extractTarGzStream(archivePath, destDir, strip, maxBytes);
  }
  if (options.format === 'tar.xz') {
    return extractTarXzStream(archivePath, destDir, strip, maxBytes);
  }
  if (options.format === 'raw') {
    return extractRawBinaryStream(
      archivePath,
      destDir,
      options.singleFileName ?? 'binary',
      maxBytes,
    );
  }
  if (options.format === 'gz') {
    return extractSingleGzStream(
      archivePath,
      destDir,
      options.singleFileName ?? 'binary',
      maxBytes,
    );
  }
  return extractZipStream(archivePath, destDir, strip, maxBytes);
}
