/**
 * @file 只读 TAR / TAR.GZ 流式扫描与单条目提取实现。
 * @implementation 支持 USTAR、GNU LongLink 与 PAX 扩展路径，跳过符号链接与非普通文件并强制条目数与解压体积上限。
 * @updated 2026-12-22T23:46:00-08:00
 */
import type { Readable } from 'node:stream';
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
  type SupportedArchiveFormat,
} from './archive-common.js';

const TAR_BLOCK_SIZE = 512;

function readTarString(buf: Buffer, offset: number, length: number): string {
  const slice = buf.subarray(offset, offset + length);
  const zero = slice.indexOf(0);
  return slice.subarray(0, zero === -1 ? slice.length : zero).toString('utf8');
}

function readTarOctal(buf: Buffer, offset: number, length: number): number {
  const raw = readTarString(buf, offset, length).trim();
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 8);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function parsePaxRecords(data: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  const text = data.toString('utf8');
  let cursor = 0;
  while (cursor < text.length) {
    const space = text.indexOf(' ', cursor);
    if (space === -1) break;
    const length = Number.parseInt(text.slice(cursor, space), 10);
    if (!Number.isFinite(length) || length <= 0) break;
    const record = text.slice(space + 1, cursor + length);
    const eq = record.indexOf('=');
    if (eq !== -1) {
      const key = record.slice(0, eq);
      const value = record.slice(eq + 1).replace(/\n$/u, '');
      out[key] = value;
    }
    cursor += length;
  }
  return out;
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
): Promise<void> {
  let pending = Buffer.alloc(0);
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

        // Two consecutive zero blocks mark end-of-archive.
        if (header.every((byte) => byte === 0)) {
          stopped = true;
          return;
        }

        const typeFlag = String.fromCharCode(header[156] ?? 0);
        const nameField = readTarString(header, 0, 100);
        const prefixField = readTarString(header, 345, 155);
        const rawName = prefixField ? `${prefixField}/${nameField}` : nameField;
        const headerSize = readTarOctal(header, 124, 12);
        const paxSizeRaw = pendingPax.size ? Number.parseInt(pendingPax.size, 10) : Number.NaN;
        const size = Number.isSafeInteger(paxSizeRaw) && paxSizeRaw >= 0 ? paxSizeRaw : headerSize;
        const mtimeSec = readTarOctal(header, 136, 12);
        const pad = (TAR_BLOCK_SIZE - (size % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE;

        if (typeFlag === 'L' || typeFlag === 'x') {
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
        if (shouldCollect && size > MAX_ARCHIVE_ENTRY_BYTES) {
          throw new AppError(
            'FILE_TOO_LARGE',
            `压缩包条目解压体积超过 ${Math.round(MAX_ARCHIVE_ENTRY_BYTES / (1024 * 1024))} MiB 限制。`,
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
            const decision = onEntry({ ...meta, body: Buffer.alloc(0) });
            if (decision === 'stop') {
              stopped = true;
              return;
            }
            state = 'header';
          } else {
            state = 'body';
          }
        } else {
          const decision = onEntry(meta);
          if (decision === 'stop') {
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
        if (remainingBody === 0) {
          state = 'header';
        }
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
    input.once('close', () => done());
    input.once('error', (err) => done(err instanceof Error ? err : new Error(String(err))));
  });
}

export async function listTarEntries(
  stream: Readable,
  format: 'tar.gz' | 'tar',
  totalSize: number,
): Promise<ArchiveListingResult> {
  const entries: ArchiveEntryItem[] = [];
  let truncated = false;
  const tarInput = format === 'tar.gz' ? stream.pipe(createGunzip()) : stream;

  await scanTarStream(tarInput, (meta) => {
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

  return {
    format,
    totalSize,
    entryCount: entries.length,
    truncated,
    entries: sortArchiveEntries(entries),
  };
}

