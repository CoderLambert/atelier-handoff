/**
 * @file 只读 TAR / TAR.GZ 流式扫描与单条目提取实现。
 * @implementation 支持 USTAR、GNU base-256、GNU LongLink 与字节精确 UTF-8 PAX 扩展路径，跳过符号链接并强制元数据、累计解压与单条目体积上限。
 * @updated 2026-12-26T02:10:00-06:00
 */
import { Transform, type Readable } from 'node:stream';
import { posix } from 'node:path';
import { createGunzip } from 'node:zlib';
import { AppError } from '#shared/errors.js';
import {
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_ENTRY_BYTES,
  normalizeSafeArchiveEntryPath,
  sortArchiveEntries,
  type ArchiveEntryItem,
  type ArchiveListingResult,
} from './archive-common.js';

const TAR_BLOCK_SIZE = 512;
export const MAX_TAR_SPECIAL_HEADER_BYTES = 64 * 1024;
export const MAX_TAR_DECOMPRESSED_BYTES = 512 * 1024 * 1024;

function readTarString(buf: Buffer, offset: number, length: number): string {
  const slice = buf.subarray(offset, offset + length);
  const zero = slice.indexOf(0);
  return slice.subarray(0, zero === -1 ? slice.length : zero).toString('utf8');
}

function readTarNumber(buf: Buffer, offset: number, length: number): number {
  const first = buf[offset] ?? 0;
  // GNU base-256 positive integer encoding (high bit 0x80 set, sign bit 0x40 clear).
  if ((first & 0x80) !== 0) {
    if ((first & 0x40) !== 0) return 0;
    let value = first & 0x3f;
    for (let i = 1; i < length; i += 1) {
      value = value * 256 + (buf[offset + i] ?? 0);
      if (!Number.isSafeInteger(value)) return 0;
    }
    return value;
  }
  const raw = readTarString(buf, offset, length).trim();
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 8);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

// POSIX.1-2001 PAX records count UTF-8 bytes; slice strictly by Buffer byte offsets.
export function parsePaxRecords(data: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  let cursor = 0;
  while (cursor < data.length) {
    const space = data.indexOf(0x20, cursor);
    if (space === -1) break;
    const lenStr = data.subarray(cursor, space).toString('ascii');
    const length = Number.parseInt(lenStr, 10);
    if (!Number.isFinite(length) || length <= space - cursor + 1) break;
    const recordEnd = Math.min(cursor + length, data.length);
    const payloadEnd =
      recordEnd > space + 1 && data[recordEnd - 1] === 0x0a ? recordEnd - 1 : recordEnd;
    const recordBuf = data.subarray(space + 1, payloadEnd);
    const eq = recordBuf.indexOf(0x3d);
    if (eq !== -1) {
      const key = recordBuf.subarray(0, eq).toString('utf8');
      const value = recordBuf.subarray(eq + 1).toString('utf8');
      out[key] = value;
    }
    cursor += length;
  }
  return out;
}

export function createBoundedTarInput(
  source: Readable,
  format: 'tar.gz' | 'tar',
  maxDecompressedBytes = MAX_TAR_DECOMPRESSED_BYTES,
): { readonly input: Readable; readonly cleanup: () => void } {
  if (format === 'tar') {
    return {
      input: source,
      cleanup: () => {
        if (!source.destroyed) source.destroy();
      },
    };
  }

  const gunzip = createGunzip();
  let totalBytes = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      totalBytes += chunk.byteLength;
      if (totalBytes > maxDecompressedBytes) {
        callback(
          new AppError(
            'FILE_TOO_LARGE',
            `压缩包累计解压体积超过 ${Math.round(maxDecompressedBytes / (1024 * 1024))} MiB 限制。`,
            413,
          ),
        );
        return;
      }
      callback(null, chunk);
    },
  });

  const forwardError = (err: Error) => {
    if (!limiter.destroyed) limiter.destroy(err);
  };
  source.once('error', forwardError);
  gunzip.once('error', forwardError);
  source.pipe(gunzip).pipe(limiter);

  return {
    input: limiter,
    cleanup: () => {
      source.unpipe(gunzip);
      gunzip.unpipe(limiter);
      if (!limiter.destroyed) limiter.destroy();
      if (!gunzip.destroyed) gunzip.destroy();
      if (!source.destroyed) source.destroy();
    },
  };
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
  let pending: Buffer = Buffer.alloc(0);
  let state: 'header' | 'body' | 'skip' = 'header';
  let remainingBody = 0;
  let remainingPad = 0;
  let activeMeta: { path: string; isDirectory: boolean; size: number; mtimeMs: number } | null =
    null;
  let bodyChunks: Buffer[] = [];
  let specialKind: 'longlink' | 'pax' | null = null;
  let pendingLongName: string | null = null;
  let pendingPax: Record<string, string> = {};
  let stopped = false;

  const consumeChunk = (chunk: Buffer) => {
    if (stopped) return;
    pending = pending.length > 0 ? Buffer.concat([pending, chunk]) : chunk;

    while (!stopped) {
      if (state === 'header') {
        if (pending.length < TAR_BLOCK_SIZE) return;
        const header = pending.subarray(0, TAR_BLOCK_SIZE);
        pending = pending.subarray(TAR_BLOCK_SIZE);

        if (header.every((byte) => byte === 0)) {
          stopped = true;
          return;
        }

        const typeFlag = String.fromCharCode(header[156] ?? 0);
        const nameField = readTarString(header, 0, 100);
        const prefixField = readTarString(header, 345, 155);
        const rawName = prefixField ? `${prefixField}/${nameField}` : nameField;
        const headerSize = readTarNumber(header, 124, 12);
        const paxSizeRaw = pendingPax.size ? Number.parseInt(pendingPax.size, 10) : Number.NaN;
        const size = Number.isSafeInteger(paxSizeRaw) && paxSizeRaw >= 0 ? paxSizeRaw : headerSize;
        const mtimeSec = readTarNumber(header, 136, 12);
        const pad = (TAR_BLOCK_SIZE - (size % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE;

        if (typeFlag === 'L' || typeFlag === 'x') {
          if (size > MAX_TAR_SPECIAL_HEADER_BYTES) {
            throw new AppError('FILE_TOO_LARGE', 'TAR 扩展元数据体积超出安全限制。', 413);
          }
          specialKind = typeFlag === 'L' ? 'longlink' : 'pax';
          bodyChunks = [];
          remainingBody = size;
          remainingPad = pad;
          state = size > 0 ? 'body' : 'header';
          continue;
        }

        const effectiveName = pendingPax.path || pendingLongName || rawName;
        pendingLongName = null;
        pendingPax = {};

        // Skip symlinks (2), hard links (1), and global pax headers (g).
        if (typeFlag === '1' || typeFlag === '2' || typeFlag === 'g') {
          remainingBody = size + pad;
          remainingPad = 0;
          state = remainingBody > 0 ? 'skip' : 'header';
          continue;
        }

        const isDirectory = typeFlag === '5' || effectiveName.endsWith('/');
        const normalized = normalizeSafeArchiveEntryPath(effectiveName);
        if (!normalized) {
          remainingBody = size + pad;
          remainingPad = 0;
          state = remainingBody > 0 ? 'skip' : 'header';
          continue;
        }

        const shouldCollect =
          !isDirectory && collectTargetPath !== undefined && normalized === collectTargetPath;
        if (shouldCollect && size > maxEntryBytes) {
          throw new AppError(
            'FILE_TOO_LARGE',
            `压缩包条目解压体积超过 ${Math.max(1, Math.round(maxEntryBytes / (1024 * 1024)))} MiB 限制。`,
            413,
          );
        }

        const meta = {
          path: normalized,
          isDirectory,
          size: isDirectory ? 0 : size,
          mtimeMs: mtimeSec * 1000,
        };

        if (shouldCollect) {
          activeMeta = meta;
          specialKind = null;
          bodyChunks = [];
          remainingBody = size;
          remainingPad = pad;
          if (size === 0) {
            if (onEntry({ ...meta, body: Buffer.alloc(0) }) === 'stop') {
              stopped = true;
              return;
            }
            state = 'header';
          } else {
            state = 'body';
          }
        } else {
          if (onEntry(meta) === 'stop') {
            stopped = true;
            return;
          }
          remainingBody = size + pad;
          remainingPad = 0;
          state = remainingBody > 0 ? 'skip' : 'header';
        }
      } else if (state === 'skip') {
        if (pending.length === 0) return;
        const toDrop = Math.min(pending.length, remainingBody);
        pending = pending.subarray(toDrop);
        remainingBody -= toDrop;
        if (remainingBody === 0) state = 'header';
      } else {
        if (pending.length === 0) return;
        const toTake = Math.min(pending.length, remainingBody);
        bodyChunks.push(Buffer.from(pending.subarray(0, toTake)));
        pending = pending.subarray(toTake);
        remainingBody -= toTake;
        if (remainingBody === 0) {
          const collected = Buffer.concat(bodyChunks);
          bodyChunks = [];
          if (specialKind === 'longlink') {
            pendingLongName = collected.toString('utf8').replace(/\0+$/u, '');
          } else if (specialKind === 'pax') {
            pendingPax = parsePaxRecords(collected);
          } else if (activeMeta) {
            const decision = onEntry({ ...activeMeta, body: collected });
            activeMeta = null;
            if (decision === 'stop') {
              stopped = true;
              return;
            }
          }
          specialKind = null;
          if (remainingPad > 0) {
            remainingBody = remainingPad;
            remainingPad = 0;
            state = 'skip';
          } else {
            state = 'header';
          }
        }
      }
    }
  };

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const done = (err?: Error) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve();
    };

    input.on('data', (chunk: Buffer | string) => {
      try {
        consumeChunk(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        if (stopped) {
          input.destroy();
          done();
        }
      } catch (err) {
        input.destroy();
        done(err instanceof Error ? err : new Error(String(err)));
      }
    });
    input.once('end', () => done());
    input.once('error', (err) => done(err instanceof Error ? err : new Error(String(err))));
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
