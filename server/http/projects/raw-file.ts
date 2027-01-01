/**
 * @file 提供项目工作区媒体与二进制文件的只读流式响应与 HTTP Range 支持。
 * @implementation 复用 resolveProjectReadTarget 与 openReadOnly(noFollow) 防路径穿越和符号链接逃逸，按安全白名单设置 MIME 与 sandbox CSP 防 SVG XSS，通过 FileHandle 流式输出严禁将二进制按 UTF-8 读入内存。
 * @updated 2027-01-01T16:56:40+08:00
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, extname } from 'node:path';
import { AppError } from '#shared/errors.js';
import { resolveProjectReadTarget } from '#server/infra/attachments/files.js';
import { fileVersion } from '#server/infra/platform/file-version.js';
import { openReadOnly } from '#server/infra/platform/fs-safe.js';
import { closeQuietly } from '#shared/utils/async.js';

export const DEFAULT_MAX_RAW_FILE_BYTES = 500 * 1024 * 1024;

const SAFE_MEDIA_MIME_BY_EXT: Readonly<Record<string, string>> = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.xlsm': 'application/vnd.ms-excel.sheet.macroEnabled.12',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.csv': 'text/csv; charset=utf-8',
  '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.zip': 'application/zip',
  '.tar': 'application/x-tar',
  '.gz': 'application/gzip',
  '.tgz': 'application/gzip',
});

const SAFE_ARCHIVE_TEXT_EXTS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.jsonl',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.env',
  '.xml',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.less',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.mts',
  '.cts',
  '.jsx',
  '.tsx',
  '.vue',
  '.svelte',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.cs',
  '.php',
  '.sh',
  '.bash',
  '.zsh',
  '.sql',
  '.graphql',
  '.log',
]);

export function resolveArchiveEntryMimeType(entryPath: string): string {
  const ext = extname(entryPath).toLowerCase();
  const mediaMime = SAFE_MEDIA_MIME_BY_EXT[ext];
  if (mediaMime) return mediaMime;
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.md' || ext === '.markdown') return 'text/markdown; charset=utf-8';
  if (SAFE_ARCHIVE_TEXT_EXTS.has(ext)) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

export function resolveRawMediaMimeType(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  return SAFE_MEDIA_MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export function buildInlineContentDisposition(filePath: string): string {
  const name = basename(filePath) || 'file';
  const asciiFallback = name.replace(/[^a-zA-Z0-9._-]/gu, '_') || 'file';
  return `inline; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export type ParsedByteRange =
  | { readonly kind: 'valid'; readonly start: number; readonly end: number }
  | { readonly kind: 'invalid' };

export function parseSingleByteRange(header: string, totalSize: number): ParsedByteRange {
  if (totalSize <= 0) return { kind: 'invalid' };
  const trimmed = header.trim();
  if (!trimmed.toLowerCase().startsWith('bytes=')) return { kind: 'invalid' };
  const spec = trimmed.slice('bytes='.length).trim();
  // Reject multi-range specs or empty specs cleanly.
  if (!spec || spec.includes(',')) return { kind: 'invalid' };
  const dashIndex = spec.indexOf('-');
  if (dashIndex === -1) return { kind: 'invalid' };

  const startRaw = spec.slice(0, dashIndex).trim();
  const endRaw = spec.slice(dashIndex + 1).trim();

  if (startRaw === '' && endRaw === '') return { kind: 'invalid' };

  if (startRaw === '') {
    if (!/^\d+$/u.test(endRaw)) return { kind: 'invalid' };
    const suffixLength = Number.parseInt(endRaw, 10);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return { kind: 'invalid' };
    const start = Math.max(0, totalSize - suffixLength);
    return { kind: 'valid', start, end: totalSize - 1 };
  }

  if (!/^\d+$/u.test(startRaw)) return { kind: 'invalid' };
  const start = Number.parseInt(startRaw, 10);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) {
    return { kind: 'invalid' };
  }

  if (endRaw === '') {
    return { kind: 'valid', start, end: totalSize - 1 };
  }

  if (!/^\d+$/u.test(endRaw)) return { kind: 'invalid' };
  const parsedEnd = Number.parseInt(endRaw, 10);
  if (!Number.isSafeInteger(parsedEnd) || parsedEnd < start) {
    return { kind: 'invalid' };
  }
  const end = Math.min(parsedEnd, totalSize - 1);
  return { kind: 'valid', start, end };
}

export async function streamProjectRawFile({
  req,
  res,
  directory,
  relativePath,
  method,
  maxBytes = DEFAULT_MAX_RAW_FILE_BYTES,
}: {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly directory: string;
  readonly relativePath: string;
  readonly method: string;
  readonly maxBytes?: number;
}): Promise<true> {
  const trimmedPath = relativePath.trim();
  if (!trimmedPath) {
    throw new AppError('INVALID_INPUT', '缺少文件路径参数。', 400);
  }
  if (trimmedPath.startsWith('@external/')) {
    throw new AppError('PATH_DENIED', '外部依赖文件不支持原始流预览。', 403);
  }

  const { openPath, normalizedRelative, isReadOnlyDep } = await resolveProjectReadTarget(
    directory,
    trimmedPath,
    { allowReadOnlyDependencies: true },
  );

  const handle = await openReadOnly(openPath, { noFollow: true, nonBlock: false });
  let streamStarted = false;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || (!isReadOnlyDep && stat.nlink !== 1)) {
      throw new AppError('PATH_DENIED', '文件状态已改变。', 409);
    }
    if (stat.size > maxBytes) {
      throw new AppError(
        'FILE_TOO_LARGE',
        `文件大小为 ${stat.size} 字节，超过 ${Math.round(maxBytes / (1024 * 1024))} MiB 预览限制。`,
        413,
      );
    }

    const mimeType = resolveRawMediaMimeType(normalizedRelative);
    const baseHeaders: Record<string, string | number> = {
      'Content-Type': mimeType,
      'Content-Disposition': buildInlineContentDisposition(normalizedRelative),
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Accept-Ranges': 'bytes',
      'Last-Modified': stat.mtime.toUTCString(),
      'X-Atelier-Mtime-Ms': String(stat.mtimeMs),
      'X-Atelier-File-Version': fileVersion(stat),
      ...(isReadOnlyDep || !(stat.mode & 0o222) ? { 'X-Atelier-Read-Only': '1' } : {}),
    };

    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    let statusCode = 200;
    let start = 0;
    let end = stat.size > 0 ? stat.size - 1 : 0;

    if (rangeHeader) {
      const parsed = parseSingleByteRange(rangeHeader, stat.size);
      if (parsed.kind === 'invalid') {
        res.writeHead(416, {
          ...baseHeaders,
          'Content-Range': `bytes */${stat.size}`,
          'Content-Length': 0,
        });
        res.end();
        return true;
      }
      statusCode = 206;
      start = parsed.start;
      end = parsed.end;
      baseHeaders['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
    }

    const contentLength = stat.size === 0 ? 0 : end - start + 1;
    baseHeaders['Content-Length'] = contentLength;

    if (method === 'HEAD' || contentLength === 0) {
      res.writeHead(statusCode, baseHeaders);
      res.end();
      return true;
    }

    res.writeHead(statusCode, baseHeaders);
    streamStarted = true;
    const readStream = handle.createReadStream({ start, end, autoClose: true });
    await new Promise<void>((resolve, reject) => {
      const onClose = () => {
        if (!readStream.destroyed) readStream.destroy();
        resolve();
      };
      res.once('close', onClose);
      readStream.once('error', (err) => {
        res.off('close', onClose);
        if (!readStream.destroyed) readStream.destroy();
        if (res.headersSent) {
          res.destroy(err);
          resolve();
          return;
        }
        reject(err);
      });
      res.once('finish', () => {
        res.off('close', onClose);
        resolve();
      });
      readStream.pipe(res);
    });
    return true;
  } finally {
    if (!streamStarted) {
      await closeQuietly(handle);
    }
  }
}
