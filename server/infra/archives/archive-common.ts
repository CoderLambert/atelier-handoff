/**
 * @file 压缩包与 PPTX 预览共享安全路径校验、只读打开与 ZIP 流式读取原语。
 * @implementation 复用项目文件只读路径校验与 O_NOFOLLOW 打开策略，提供 Zip Slip 路径规范化与有界流读取。
 * @updated 2026-12-26T02:10:00-06:00
 */
import type { Readable } from 'node:stream';
import { posix } from 'node:path';
import yauzl, { type Entry as ZipEntry, type ZipFile } from 'yauzl';
import { AppError } from '#shared/errors.js';
import { openReadOnly } from '#server/infra/platform/fs-safe.js';
import { resolveProjectReadTarget } from '#server/infra/attachments/files.js';
import { closeQuietly } from '#shared/utils/async.js';

export const MAX_ARCHIVE_ENTRIES = 2_000;
export const MAX_ARCHIVE_ENTRY_BYTES = 20 * 1024 * 1024;
export const MAX_PPTX_SLIDES = 200;
export const MAX_PPTX_XML_ENTRY_BYTES = 2 * 1024 * 1024;

export type SupportedArchiveFormat = 'zip' | 'tar.gz' | 'tar';

export interface ArchiveEntryItem {
  readonly path: string;
  readonly name: string;
  readonly isDirectory: boolean;
  readonly size: number;
  readonly compressedSize?: number;
  readonly mtimeMs?: number;
}

export interface ArchiveListingResult {
  readonly format: SupportedArchiveFormat;
  readonly totalSize: number;
  readonly entryCount: number;
  readonly truncated: boolean;
  readonly entries: readonly ArchiveEntryItem[];
}

export interface PptxSlideImage {
  readonly entryPath: string;
  readonly name: string;
}

export interface PptxTextParagraph {
  readonly text: string;
  readonly align: 'left' | 'center' | 'right';
  readonly fontSizePt?: number;
  readonly bold?: boolean;
  readonly color?: string;
}

export type PptxSlideElement =
  | {
      readonly kind: 'shape';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly fillColor?: string;
      readonly borderColor?: string;
      readonly imageEntryPath?: string;
      readonly paragraphs: readonly PptxTextParagraph[];
    }
  | {
      readonly kind: 'image';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly entryPath: string;
      readonly name: string;
    }
  | {
      readonly kind: 'table';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly rows: readonly (readonly string[])[];
    };

export interface PptxSlideItem {
  readonly index: number;
  readonly title: string;
  readonly paragraphs: readonly string[];
  readonly tables: readonly (readonly (readonly string[])[])[];
  readonly notes: string;
  readonly images: readonly PptxSlideImage[];
  readonly bgColor?: string;
  readonly bgImage?: PptxSlideImage;
  readonly elements?: readonly PptxSlideElement[];
}

export interface PptxDeckResult {
  readonly totalSize: number;
  readonly slideCount: number;
  readonly truncated: boolean;
  readonly slideWidth?: number;
  readonly slideHeight?: number;
  readonly pdfAvailable?: boolean;
  readonly slides: readonly PptxSlideItem[];
}

export function detectArchiveFormat(filePath: string): SupportedArchiveFormat | null {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.zip') || lower.endsWith('.pptx') || lower.endsWith('.docx')) return 'zip';
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'tar.gz';
  if (lower.endsWith('.tar')) return 'tar';
  return null;
}

export function normalizeSafeArchiveEntryPath(rawPath: string): string | null {
  const replaced = rawPath.replace(/\\/gu, '/');
  if (!replaced || replaced.includes('\0')) return null;
  if (replaced.startsWith('/') || /^[a-zA-Z]:/u.test(replaced)) return null;
  const trimmed = replaced.replace(/\/+$/u, '');
  if (!trimmed) return null;
  const segments = trimmed.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  if (segments.length === 0 || segments.some((segment) => segment === '..')) return null;
  const normalized = posix.normalize(segments.join('/'));
  if (
    !normalized ||
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.includes('/../')
  ) {
    return null;
  }
  return normalized;
}

export async function openVerifiedArchiveFile(directory: string, relativePath: string) {
  const trimmedPath = relativePath.trim();
  if (!trimmedPath) {
    throw new AppError('INVALID_INPUT', '缺少文件路径参数。', 400);
  }
  if (trimmedPath.startsWith('@external/')) {
    throw new AppError('PATH_DENIED', '外部依赖文件不支持归档预览。', 403);
  }
  const { openPath, normalizedRelative, isReadOnlyDep } = await resolveProjectReadTarget(
    directory,
    trimmedPath,
    { allowReadOnlyDependencies: true },
  );
  const handle = await openReadOnly(openPath, { noFollow: true, nonBlock: false });
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || (!isReadOnlyDep && stat.nlink !== 1)) {
      throw new AppError('PATH_DENIED', '文件状态已改变。', 409);
    }
    return { handle, stat, normalizedRelative, openPath, isReadOnlyDep };
  } catch (err) {
    await closeQuietly(handle);
    throw err;
  }
}

export function openYauzlFromFd(fd: number): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.fromFd(
      fd,
      { lazyEntries: true, autoClose: false, decodeStrings: false },
      (err, zipFile) => {
        if (err || !zipFile) {
          reject(err ?? new Error('无法打开 ZIP 文件。'));
          return;
        }
        resolve(zipFile);
      },
    );
  });
}

export function openZipEntryReadStream(zipFile: ZipFile, entry: ZipEntry): Promise<Readable> {
  return new Promise((resolve, reject) => {
    zipFile.openReadStream(entry, (err, stream) => {
      if (err || !stream) {
        reject(err ?? new Error('无法读取压缩包条目流。'));
        return;
      }
      resolve(stream);
    });
  });
}

export function readStreamLimited(stream: Readable, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      stream.destroy();
      reject(err);
    };

    stream.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > maxBytes) {
        fail(
          new AppError(
            'FILE_TOO_LARGE',
            `压缩包条目解压体积超过 ${Math.round(maxBytes / (1024 * 1024))} MiB 限制。`,
            413,
          ),
        );
        return;
      }
      chunks.push(buf);
    });
    stream.once('error', (err) => fail(err instanceof Error ? err : new Error(String(err))));
    stream.once('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, total));
    });
  });
}

export function isZipSymlink(entry: ZipEntry): boolean {
  const mode = (entry.externalFileAttributes >>> 16) & 0xf000;
  return mode === 0xa000;
}

export function sortArchiveEntries(entries: ArchiveEntryItem[]): ArchiveEntryItem[] {
  return entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.path.localeCompare(b.path);
  });
}

const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });
const gb18030Decoder = new TextDecoder('gb18030');

/**
 * Decodes raw ZIP entry filename bytes without crashing on Windows backslashes or `..`
 * (which yauzl's built-in string decoder rejects fatally) and falls back to GB18030 for
 * legacy Chinese Windows archives created without the UTF-8 flag (bit 11).
 */
export function decodeZipEntryName(entry: ZipEntry): string {
  const raw = entry.fileName as unknown;
  if (typeof raw === 'string') return raw;
  if (!Buffer.isBuffer(raw) && !(raw instanceof Uint8Array)) return '';
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  const isUtf8Flag = (entry.generalPurposeBitFlag & 0x800) !== 0;
  if (isUtf8Flag) {
    return Buffer.from(bytes).toString('utf8');
  }
  try {
    return utf8FatalDecoder.decode(bytes);
  } catch {
    try {
      return gb18030Decoder.decode(bytes);
    } catch {
      return Buffer.from(bytes).toString('utf8');
    }
  }
}
