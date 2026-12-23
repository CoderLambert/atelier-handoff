/**
 * @file 提供项目内只读压缩包目录列表与单条目流式读取入口（并聚合导出 PPTX 解析器）。
 * @implementation 对 .zip 使用 yauzl.fromFd 延迟枚举，对 .tar/.tar.gz/.tgz 委派给 archive-tar 流式扫描，单条目响应附带 CSP sandbox 与 nosniff 防护。
 * @updated 2026-12-22T23:46:00-08:00
 */
import type { ServerResponse } from 'node:http';
import { posix } from 'node:path';
import type { Entry as ZipEntry } from 'yauzl';
import { AppError } from '#shared/errors.js';
import { buildInlineContentDisposition, resolveArchiveEntryMimeType } from './raw-file.js';
import {
  decodeZipEntryName,
  detectArchiveFormat,
  isZipSymlink,
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_ENTRY_BYTES,
  normalizeSafeArchiveEntryPath,
  openVerifiedArchiveFile,
  openYauzlFromFd,
  openZipEntryReadStream,
  readStreamLimited,
  sortArchiveEntries,
  type ArchiveEntryItem,
  type ArchiveListingResult,
} from './archive-common.js';
import { createBoundedTarInput, listTarEntries, scanTarStream } from './archive-tar.js';

export {
  detectArchiveFormat,
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_ENTRY_BYTES,
  MAX_PPTX_SLIDES,
  normalizeSafeArchiveEntryPath,
  type ArchiveEntryItem,
  type ArchiveListingResult,
  type PptxDeckResult,
  type PptxSlideImage,
  type PptxSlideItem,
  type SupportedArchiveFormat,
} from './archive-common.js';
export { inspectProjectPptxDeck } from './pptx-preview.js';

async function listZipEntries(fd: number, totalSize: number): Promise<ArchiveListingResult> {
  const zipFile = await openYauzlFromFd(fd);
  const entries: ArchiveEntryItem[] = [];
  let truncated = false;

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        if (err) reject(err);
        else resolve();
      };

      zipFile.on('entry', (entry: ZipEntry) => {
        if (isZipSymlink(entry)) {
          zipFile.readEntry();
          return;
        }
        const rawName = decodeZipEntryName(entry);
        const isDirectory = rawName.endsWith('/') || rawName.endsWith('\\');
        const normalized = normalizeSafeArchiveEntryPath(rawName);
        if (!normalized) {
          zipFile.readEntry();
          return;
        }
        if (entries.length >= MAX_ARCHIVE_ENTRIES) {
          truncated = true;
          done();
          return;
        }
        entries.push({
          path: normalized,
          name: posix.basename(normalized),
          isDirectory,
          size: isDirectory ? 0 : entry.uncompressedSize,
          compressedSize: isDirectory ? 0 : entry.compressedSize,
          mtimeMs: entry.getLastModDate().getTime(),
        });
        zipFile.readEntry();
      });
      zipFile.once('end', () => done());
      zipFile.once('error', (err) => done(err instanceof Error ? err : new Error(String(err))));
      zipFile.readEntry();
    });
  } finally {
    zipFile.close();
  }

  return {
    format: 'zip',
    totalSize,
    entryCount: entries.length,
    truncated,
    entries: sortArchiveEntries(entries),
  };
}


export async function listProjectArchiveEntries({
  directory,
  relativePath,
}: {
  readonly directory: string;
  readonly relativePath: string;
}): Promise<ArchiveListingResult> {
  const { handle, stat, normalizedRelative } = await openVerifiedArchiveFile(
    directory,
    relativePath,
  );
  try {
    const format = detectArchiveFormat(normalizedRelative);
    if (!format) {
      throw new AppError('INVALID_INPUT', '不支持的压缩包格式。', 400);
    }
    if (format === 'zip') {
      return await listZipEntries(handle.fd, stat.size);
    }
    const stream = handle.createReadStream({ start: 0, autoClose: false });
    return await listTarEntries(stream, format, stat.size);
  } finally {
    await handle.close().catch(() => {});
  }
}

export async function streamProjectArchiveEntry({
  res,
  directory,
  relativePath,
  entryPath,
  maxEntryBytes = MAX_ARCHIVE_ENTRY_BYTES,
}: {
  readonly res: ServerResponse;
  readonly directory: string;
  readonly relativePath: string;
  readonly entryPath: string;
  readonly maxEntryBytes?: number;
}): Promise<true> {
  const safeEntry = normalizeSafeArchiveEntryPath(entryPath);
  if (!safeEntry) {
    throw new AppError('INVALID_INPUT', '压缩包条目路径无效。', 400);
  }

  const { handle, normalizedRelative } = await openVerifiedArchiveFile(directory, relativePath);
  try {
    const format = detectArchiveFormat(normalizedRelative);
    if (!format) {
      throw new AppError('INVALID_INPUT', '不支持的压缩包格式。', 400);
    }

    let content: Buffer | null = null;
    if (format === 'zip') {
      const zipFile = await openYauzlFromFd(handle.fd);
      try {
        content = await new Promise<Buffer | null>((resolve, reject) => {
          let settled = false;
          const done = (err?: Error, buf?: Buffer | null) => {
            if (settled) return;
            settled = true;
            if (err) reject(err);
            else resolve(buf ?? null);
          };

          zipFile.on('entry', (entry: ZipEntry) => {
            const rawName = decodeZipEntryName(entry);
            if (isZipSymlink(entry) || rawName.endsWith('/') || rawName.endsWith('\\')) {
              zipFile.readEntry();
              return;
            }
            const normalized = normalizeSafeArchiveEntryPath(rawName);
            if (normalized !== safeEntry) {
              zipFile.readEntry();
              return;
            }
            if (entry.uncompressedSize > maxEntryBytes) {
              done(
                new AppError(
                  'FILE_TOO_LARGE',
                  `压缩包条目解压体积超过 ${Math.max(1, Math.round(maxEntryBytes / (1024 * 1024)))} MiB 限制。`,
                  413,
                ),
              );
              return;
            }
            void openZipEntryReadStream(zipFile, entry)
              .then((stream) => readStreamLimited(stream, maxEntryBytes))
              .then((buf) => done(undefined, buf))
              .catch((err) => done(err instanceof Error ? err : new Error(String(err))));
          });
          zipFile.once('end', () => done(undefined, null));
          zipFile.once('error', (err) => done(err instanceof Error ? err : new Error(String(err))));
          zipFile.readEntry();
        });
      } finally {
        zipFile.close();
      }
    } else {
      const stream = handle.createReadStream({ start: 0, autoClose: false });
      const bounded = createBoundedTarInput(stream, format);
      try {
        await scanTarStream(
          bounded.input,
          (meta) => {
            if (meta.path === safeEntry && meta.body !== undefined) {
              content = meta.body;
              return 'stop';
            }
            return 'continue';
          },
          safeEntry,
          maxEntryBytes,
        );
      } finally {
        bounded.cleanup();
      }
    }

    if (content === null) {
      throw new AppError('NOT_FOUND', '压缩包中未找到指定条目。', 404);
    }

    res.writeHead(200, {
      'Content-Type': resolveArchiveEntryMimeType(safeEntry),
      'Content-Length': content.byteLength,
      'Content-Disposition': buildInlineContentDisposition(safeEntry),
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    res.end(content);
    return true;
  } finally {
    await handle.close().catch(() => {});
  }
}

