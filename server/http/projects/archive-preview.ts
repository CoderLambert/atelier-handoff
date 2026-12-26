/**
 * @file 项目只读压缩包预览的薄 HTTP 响应适配层。
 * @implementation 委托 server/infra/archives/archive-preview 读取目录与单条目，仅负责写出 CSP sandbox、nosniff 与 Content-Disposition HTTP 响应头。
 * @updated 2026-12-26T02:10:00-06:00
 */
import type { ServerResponse } from 'node:http';
import {
  listProjectArchiveEntries,
  MAX_ARCHIVE_ENTRY_BYTES,
  readProjectArchiveEntry,
} from '#server/infra/archives/archive-preview.js';
import { buildInlineContentDisposition, resolveArchiveEntryMimeType } from './raw-file.js';

export { listProjectArchiveEntries };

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
  const { safeEntry, content } = await readProjectArchiveEntry({
    directory,
    relativePath,
    entryPath,
    maxEntryBytes,
  });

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
}
