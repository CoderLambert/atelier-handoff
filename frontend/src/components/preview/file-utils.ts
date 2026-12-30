/**
 * @file 文件预览插件注册与数据结构适配。
 * @implementation 注册 FileVista 原生完整插件（PDF/DOCX/PPTX/ZIP/RTF/EPUB 及基础媒体插件），并保留宿主增强适配器（专业图片/PDF/流式音视频、SheetJS 表格与 TAR 归档流式浏览）。
 * @updated 2026-12-30T08:22:00-08:00
 */
import { getTranslator } from '@/i18n';
import {
  audioPlugin,
  createPreviewPluginRegistry,
  csvPlugin,
  detectFileType,
  imagePlugin,
  markdownPlugin,
  sourceCodePlugin,
  svgPlugin,
  textPlugin,
  videoPlugin,
  type FileInfo,
  type FileType,
  type LargeFilePolicy,
  type PreviewError,
} from '@lamberl-lee/file-preview';
import { docxPlugin } from '@lamberl-lee/file-preview/plugins/docx';
import { epubPlugin } from '@lamberl-lee/file-preview/plugins/epub';
import { pdfPlugin } from '@lamberl-lee/file-preview/plugins/pdf';
import { pptxPlugin } from '@lamberl-lee/file-preview/plugins/pptx';
import { rtfPlugin } from '@lamberl-lee/file-preview/plugins/rtf';
import { zipPlugin } from '@lamberl-lee/file-preview/plugins/zip';

export type PreviewFile = (
  | { name: string; text: string; fileType?: FileType }
  | { name: string; size: number; url: string; mimeType?: string; fileType?: FileType }
  | { name: string; bytes: ArrayBuffer; mimeType: string; fileType?: FileType }
) & {
  id?: string;
  className?: string;
  hideViewModeToggle?: boolean;
  sourceLineMap?: boolean;
  onLinkClick?: (url: string) => void;
  resolveImageSrc?: (src: string) => string | undefined;
  onError?: (error: PreviewError) => void;
};

const MEDIA_MIME_BY_EXT: Readonly<Record<string, string>> = Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  rtf: 'application/rtf',
  epub: 'application/epub+zip',
  zip: 'application/zip',
  tar: 'application/x-tar',
  tgz: 'application/gzip',
  gz: 'application/gzip',
});

function getLowerExtension(name: string): string {
  const clean = name.split(/[?#]/u)[0] ?? name;
  const dot = clean.lastIndexOf('.');
  return dot > 0 ? clean.slice(dot + 1).toLowerCase() : '';
}

function isTarArchiveName(name: string): boolean {
  const lower = (name.split(/[?#]/u)[0] ?? name).toLowerCase();
  return lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.tar');
}

function inferUrlMediaMeta(
  name: string,
  explicitMime?: string,
  explicitFileType?: FileType,
): { readonly mimeType: string; readonly fileType: FileType } {
  const ext = getLowerExtension(name);
  const mimeType = explicitMime || MEDIA_MIME_BY_EXT[ext] || '';
  if (explicitFileType) {
    return { mimeType: mimeType || 'application/octet-stream', fileType: explicitFileType };
  }
  if (ext === 'ogg' || mimeType.startsWith('audio/')) {
    return { mimeType: mimeType || 'audio/ogg', fileType: 'audio' };
  }
  if (ext === 'xlsm' || ext === 'ods') {
    return {
      mimeType: mimeType || MEDIA_MIME_BY_EXT[ext] || 'application/octet-stream',
      fileType: 'xlsx',
    };
  }
  if (ext === 'tsv') {
    return { mimeType: mimeType || 'text/tab-separated-values', fileType: 'xlsx' };
  }
  if (isTarArchiveName(name) || ext === 'zip') {
    return {
      mimeType: mimeType || MEDIA_MIME_BY_EXT[ext] || 'application/zip',
      fileType: 'zip',
    };
  }
  if (ext === 'pptx') {
    return {
      mimeType:
        mimeType || 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      fileType: 'pptx',
    };
  }
  if (ext === 'rtf') {
    return { mimeType: mimeType || 'application/rtf', fileType: 'rtf' };
  }
  if (ext === 'epub') {
    return { mimeType: mimeType || 'application/epub+zip', fileType: 'epub' };
  }
  const detected = detectFileType(name, mimeType);
  if (detected !== 'unknown') {
    return {
      mimeType: mimeType || (detected === 'pdf' ? 'application/pdf' : 'application/octet-stream'),
      fileType: detected,
    };
  }
  // Preserve backward compatibility for extensionless artifact download URLs (historically PDF).
  return { mimeType: mimeType || 'application/pdf', fileType: 'pdf' };
}

export function previewRegistry() {
  const t = getTranslator('inspector');
  return createPreviewPluginRegistry([
    sourceCodePlugin,
    textPlugin,
    csvPlugin,
    markdownPlugin,
    {
      id: 'atelier.pro-pdf',
      name: 'Pro PDF Preview',
      priority: 120,
      match: (file) => file.fileType === 'pdf',
      load: () => import('./pro-pdf-preview'),
    },
    pdfPlugin,
    {
      id: 'atelier.pro-image',
      name: 'Pro Image & SVG Preview',
      priority: 120,
      match: (file) => file.fileType === 'image' || file.fileType === 'svg',
      load: () => import('./pro-image-preview'),
    },
    imagePlugin,
    svgPlugin,
    {
      id: 'atelier.streaming-media',
      name: 'Streaming Media Preview',
      priority: 120,
      match: (file) =>
        file.source.kind === 'url' && (file.fileType === 'video' || file.fileType === 'audio'),
      load: () => import('./streaming-media'),
    },
    videoPlugin,
    audioPlugin,
    docxPlugin,
    pptxPlugin,
    rtfPlugin,
    epubPlugin,
    {
      id: 'atelier.pro-archive',
      name: 'Pro TAR Archive Preview',
      priority: 120,
      match: (file) => file.fileType === 'zip' && isTarArchiveName(file.name),
      load: () => import('./pro-archive-preview'),
    },
    zipPlugin,
    {
      id: 'atelier.spreadsheet',
      name: t('preview.spreadsheetPlugin'),
      priority: 120,
      match: (file) => file.fileType === 'xlsx' || file.fileType === 'xls',
      load: () => import('./spreadsheet'),
    },
  ]);
}

const markdownFile = /\.(?:md|markdown)$/i;
const sourceFile = /\.(?:[cm]?[jt]sx?|css|html?|json|py|sh|sql|toml|xml|ya?ml)$/i;

export function toFileInfo(file: PreviewFile): FileInfo {
  const { name } = file;
  if ('url' in file) {
    const { mimeType, fileType } = inferUrlMediaMeta(name, file.mimeType, file.fileType);
    return {
      id: file.id ?? file.url,
      name,
      size: file.size,
      type: mimeType,
      fileType,
      source: { kind: 'url', url: file.url, name },
    };
  }
  if ('bytes' in file) {
    const { mimeType, bytes } = file;
    const resolvedFileType: FileType =
      file.fileType ??
      (mimeType === 'application/pdf'
        ? 'pdf'
        : mimeType === 'image/svg+xml'
          ? 'svg'
          : mimeType.startsWith('image/')
            ? 'image'
            : mimeType.startsWith('video/')
              ? 'video'
              : mimeType.startsWith('audio/')
                ? 'audio'
                : mimeType ===
                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                  ? 'docx'
                  : mimeType ===
                      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
                    ? 'pptx'
                    : mimeType === 'application/rtf' || mimeType === 'text/rtf'
                      ? 'rtf'
                      : mimeType === 'application/epub+zip'
                        ? 'epub'
                        : mimeType === 'application/zip'
                          ? 'zip'
                          : mimeType === 'text/csv'
                            ? 'csv'
                            : mimeType === 'text/tab-separated-values'
                              ? 'xlsx'
                              : mimeType === 'application/vnd.ms-excel'
                                ? 'xls'
                                : 'xlsx');
    return {
      id: file.id ?? name,
      name,
      size: bytes.byteLength,
      type: mimeType,
      fileType: resolvedFileType,
      source: { kind: 'arrayBuffer', buffer: bytes, name, mimeType },
    };
  }
  const markdown = markdownFile.test(name);
  const blob = new Blob([file.text], { type: markdown ? 'text/markdown' : 'text/plain' });
  const simpleCsv = /\.csv$/i.test(name) && !file.text.includes('"');
  return {
    id: file.id ?? name,
    name,
    size: blob.size,
    type: blob.type,
    fileType:
      file.fileType ??
      (markdown ? 'markdown' : simpleCsv ? 'csv' : sourceFile.test(name) ? 'code' : 'text'),
    source: { kind: 'blob', blob, name },
  };
}

const HOST_MAX_PREVIEW_BYTES = 500 * 1024 * 1024;
const UNGATED_HOST_TYPES = new Set<FileType>(['pptx', 'zip', 'video', 'audio']);

/**
 * Aligns `@lamberl-lee/file-preview`'s internal `LargeFileGate` with Atelier's 500 MiB cap:
 * - Streaming media (`video`, `audio`) and large presentations/archives (`pptx`, `zip`) bypass the
 *   default 100 MiB gate (`'off'`) so FileVista's native plugins load directly without blocking.
 * - Other client-parsed formats allow up to 500 MiB instead of the 100 MiB default.
 */
export function resolveHostLargeFilePolicy(fileType: FileType): LargeFilePolicy {
  if (UNGATED_HOST_TYPES.has(fileType)) {
    return 'off';
  }
  return {
    maxBytes: HOST_MAX_PREVIEW_BYTES,
    warningBytes: 50 * 1024 * 1024,
    confirmBytes: 150 * 1024 * 1024,
  };
}
