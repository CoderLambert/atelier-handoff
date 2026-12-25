/**
 * @file 提供低内存流式 tar.gz 归档解包器与路径安全归一化工具（支持 USTAR、PAX 扩展头与 GNU LongLink）。
 * @implementation 逐块流式解压写入磁盘，按解压字节上限熔断并拦截符号链接、硬链接与路径穿越。
 * @updated 2026-12-25T11:30:00-08:00
 */
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import type { Readable } from 'node:stream';
import { mkdir } from 'node:fs/promises';
import { dirname, normalize, resolve } from 'node:path';
import { createGunzip } from 'node:zlib';
import { AppError } from '#shared/errors.js';
import { isPathInside } from '#server/infra/platform/path.js';

const TAR_BLOCK_SIZE = 512;

export function sanitizeArchiveEntryPath(rawPath: string, stripComponents = 0): string | null {
  const posix = rawPath.replace(/\\/gu, '/');
  if (posix.includes('\0')) {
    throw new AppError('INVALID_INPUT', `归档包含非法空字节路径: ${rawPath}`, 400);
  }
  if (posix.startsWith('/') || /^[a-zA-Z]:/u.test(posix)) {
    throw new AppError('INVALID_INPUT', `归档包含越界绝对路径: ${rawPath}`, 400);
  }
  const rawSegments = posix.split('/').filter((s) => s.length > 0 && s !== '.');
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

function parseCString(buffer: Buffer, start: number, length: number): string {
  const slice = buffer.subarray(start, start + length);
  const nullIdx = slice.indexOf(0);
  return (nullIdx >= 0 ? slice.subarray(0, nullIdx) : slice).toString('utf8').trim();
}

function parseOctal(buffer: Buffer, start: number, length: number): number {
  const text = parseCString(buffer, start, length).replace(/\0/gu, '').trim();
  if (!text) return 0;
  if (!/^[0-7]+$/u.test(text)) {
    throw new AppError('INVALID_INPUT', `Tarball 八进制长度字段非法: ${text}`, 400);
  }
  const parsed = Number.parseInt(text, 8);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new AppError('INVALID_INPUT', `Tarball 长度字段溢出: ${text}`, 400);
  }
  return parsed;
}

function parsePaxRecords(payload: Buffer): Record<string, string> {
  const records: Record<string, string> = {};
  let cursor = 0;
  while (cursor < payload.length) {
    const spaceIdx = payload.indexOf(0x20, cursor);
    if (spaceIdx < 0) break;
    const recordLen = Number.parseInt(payload.subarray(cursor, spaceIdx).toString('utf8'), 10);
    if (!Number.isFinite(recordLen) || recordLen <= 0 || cursor + recordLen > payload.length) break;
    const body = payload.subarray(spaceIdx + 1, cursor + recordLen).toString('utf8');
    const trimmed = body.endsWith('\n') ? body.slice(0, -1) : body;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) records[trimmed.slice(0, eqIdx)] = trimmed.slice(eqIdx + 1);
    cursor += recordLen;
  }
  return records;
}

async function extractTarReadableStream(
  tarStream: Readable,
  destDir: string,
  stripComponents: number,
  maxExtractedBytes: number,
  onCleanup: (aborted: boolean, unreadBytes: number) => void,
): Promise<number> {
  const resolvedDest = resolve(destDir);
  await mkdir(resolvedDest, { recursive: true, mode: 0o700 });

  const iter = tarStream[Symbol.asyncIterator]();
  let pending = Buffer.alloc(0);
  let eof = false;
  let totalExtracted = 0;
  let extractedFiles = 0;

  const readExact = async (count: number): Promise<Buffer | null> => {
    while (pending.length < count && !eof) {
      const next = await iter.next();
      if (next.done) {
        eof = true;
        break;
      }
      const chunk = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value);
      pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
    }
    if (pending.length < count) return null;
    const out = pending.subarray(0, count);
    pending = pending.subarray(count);
    return out;
  };

  const streamExactToFile = async (count: number, targetPath: string): Promise<void> => {
    const out = createWriteStream(targetPath, { mode: 0o600 });
    let remaining = count;
    try {
      while (remaining > 0) {
        if (pending.length === 0) {
          const next = await iter.next();
          if (next.done) {
            throw new AppError('INVALID_INPUT', 'Tarball 数据块不完整或已损坏。', 400);
          }
          pending = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value);
        }
        const take = Math.min(remaining, pending.length);
        const slice = pending.subarray(0, take);
        pending = pending.subarray(take);
        totalExtracted += take;
        if (totalExtracted > maxExtractedBytes) {
          throw new AppError('FILE_TOO_LARGE', '解压后归档总体积超过安全上限。', 413);
        }
        if (!out.write(slice)) {
          await new Promise<void>((res, rej) => {
            out.once('drain', res);
            out.once('error', rej);
          });
        }
        remaining -= take;
      }
      await new Promise<void>((res, rej) => {
        out.end(() => res());
        out.once('error', rej);
      });
    } catch (error) {
      out.on('error', () => {});
      out.destroy();
      throw error;
    }
  };

  const skipExact = async (count: number): Promise<void> => {
    let remaining = count;
    while (remaining > 0) {
      if (pending.length === 0) {
        const next = await iter.next();
        if (next.done) {
          throw new AppError('INVALID_INPUT', 'Tarball 数据块不完整或已损坏。', 400);
        }
        pending = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value);
      }
      const take = Math.min(remaining, pending.length);
      pending = pending.subarray(take);
      remaining -= take;
    }
  };

  let pendingLongPath: string | null = null;
  let pendingPaxSize: number | null = null;

  let aborted = false;
  try {
    while (true) {
      const header = await readExact(TAR_BLOCK_SIZE);
      if (!header || header.every((byte) => byte === 0)) break;

      const namePart = parseCString(header, 0, 100);
      const headerSize = parseOctal(header, 124, 12);
      const typeFlag = header[156] ?? 0;
      const prefixPart = parseCString(header, 345, 155);

      if (typeFlag === 76 || typeFlag === 120 || typeFlag === 103) {
        const metaPad = (TAR_BLOCK_SIZE - (headerSize % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE;
        if (headerSize > 64 * 1024) {
          throw new AppError('INVALID_INPUT', 'Tarball 扩展头体积过大。', 400);
        }
        const metaBuf = await readExact(headerSize);
        if (!metaBuf) throw new AppError('INVALID_INPUT', 'Tarball 扩展头不完整。', 400);
        if (metaPad > 0) await skipExact(metaPad);
        if (typeFlag === 76) {
          const raw = metaBuf.toString('utf8');
          const nullIdx = raw.indexOf('\0');
          pendingLongPath = (nullIdx >= 0 ? raw.slice(0, nullIdx) : raw).trim();
        } else if (typeFlag === 120) {
          const records = parsePaxRecords(metaBuf);
          if (records.path) pendingLongPath = records.path;
          if (records.size !== undefined) {
            if (!/^[0-9]+$/u.test(records.size)) {
              throw new AppError('INVALID_INPUT', `PAX 扩展头 size 非法: ${records.size}`, 400);
            }
            const parsedPaxSize = Number.parseInt(records.size, 10);
            if (!Number.isSafeInteger(parsedPaxSize) || parsedPaxSize < 0) {
              throw new AppError('INVALID_INPUT', `PAX 扩展头 size 溢出: ${records.size}`, 400);
            }
            pendingPaxSize = parsedPaxSize;
          }
        }
        continue;
      }

      const size = pendingPaxSize ?? headerSize;
      pendingPaxSize = null;
      const padBytes = (TAR_BLOCK_SIZE - (size % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE;
      const fullName = pendingLongPath ?? (prefixPart ? `${prefixPart}/${namePart}` : namePart);
      pendingLongPath = null;

      if (typeFlag === 50 || typeFlag === 49) {
        throw new AppError('INVALID_INPUT', `Tarball 包含不允许的链接条目: ${fullName}`, 400);
      }

      const relativeTarget = sanitizeArchiveEntryPath(fullName, stripComponents);
      if (!relativeTarget) {
        if (size + padBytes > 0) await skipExact(size + padBytes);
        continue;
      }

      const targetPath = resolve(resolvedDest, relativeTarget);
      if (!isPathInside(resolvedDest, targetPath)) {
        throw new AppError('INVALID_INPUT', `Tarball 解压路径越界: ${fullName}`, 400);
      }

      if (typeFlag === 53) {
        await mkdir(targetPath, { recursive: true, mode: 0o700 });
        if (size + padBytes > 0) await skipExact(size + padBytes);
      } else if (typeFlag === 0 || typeFlag === 48) {
        await mkdir(dirname(targetPath), { recursive: true, mode: 0o700 });
        await streamExactToFile(size, targetPath);
        if (padBytes > 0) await skipExact(padBytes);
        extractedFiles += 1;
      } else if (size + padBytes > 0) {
        await skipExact(size + padBytes);
      }
    }
  } catch (error) {
    aborted = true;
    throw error;
  } finally {
    onCleanup(aborted, pending.length);
  }

  return extractedFiles;
}

export async function extractTarGzStream(
  archivePath: string,
  destDir: string,
  stripComponents: number,
  maxExtractedBytes: number,
): Promise<number> {
  const fileStream = createReadStream(archivePath);
  const gunzip = createGunzip();
  fileStream.on('error', (err) => {
    gunzip.destroy(err);
  });
  fileStream.pipe(gunzip);
  return extractTarReadableStream(gunzip, destDir, stripComponents, maxExtractedBytes, () => {
    fileStream.destroy();
    gunzip.destroy();
  });
}

export async function extractTarXzStream(
  archivePath: string,
  destDir: string,
  stripComponents: number,
  maxExtractedBytes: number,
): Promise<number> {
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
  let trailingBytes = 0;
  let trailingOverflow = false;
  const exitPromise = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolveExit) => {
      child.once('close', (code, signal) => resolveExit({ code, signal }));
    },
  );
  const count = await extractTarReadableStream(
    child.stdout,
    destDir,
    stripComponents,
    maxExtractedBytes,
    (aborted, unreadBytes) => {
      if (aborted) {
        abortedByExtractor = true;
        child.stdout.destroy();
        if (!child.killed) child.kill('SIGKILL');
      } else {
        trailingBytes += unreadBytes;
        child.stdout.removeAllListeners('readable');
        child.stdout.on('error', () => {});
        if (trailingBytes > maxExtractedBytes) {
          trailingOverflow = true;
          child.stdout.destroy();
          if (!child.killed) child.kill('SIGKILL');
          return;
        }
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
  const exit = await exitPromise;
  if (trailingOverflow) {
    throw new AppError(
      'FILE_TOO_LARGE',
      `Tarball 尾部压缩流超出解压体积上限（${Math.round(maxExtractedBytes / 1024 / 1024)} MB）。`,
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
