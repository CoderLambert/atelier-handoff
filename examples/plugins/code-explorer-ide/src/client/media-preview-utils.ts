/**
 * @file 提供 Code Explorer IDE 媒体/二进制文件类型分流、通用多查看器解析（Open With）与原始流 URL 构造工具。
 * @implementation 按扩展名精确识别图片、SVG、视频、音频、PDF 与 Markdown 文件，结合宿主 FileViewerRegistry 动态解析可用查看器与默认偏好。
 * @updated 2027-01-01T16:56:40+08:00
 */
import type { AtelierHostFilePreviewProps, AtelierRegisteredFileViewer } from '@atelier/plugin-sdk';

export type EditorFileKind =
  | 'code'
  | 'image'
  | 'svg'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'docx'
  | 'pptx'
  | 'spreadsheet'
  | 'csv'
  | 'archive'
  | 'binary';
export type SvgViewMode = 'preview' | 'source';

export const BUILTIN_VIEWER_MEDIA = 'builtin.media-preview';
export const BUILTIN_VIEWER_MARKDOWN = 'builtin.markdown-preview';
export const BUILTIN_VIEWER_MARKDOWN_SPLIT = 'builtin.markdown-split';
export const BUILTIN_VIEWER_CODE = 'builtin.code-editor';

export const MAX_INLINE_MEDIA_PREVIEW_BYTES = 500 * 1024 * 1024;

interface MediaDescriptor {
  readonly kind: Exclude<EditorFileKind, 'code' | 'binary'>;
  readonly mimeType: string;
  readonly label: string;
  readonly previewFileType: NonNullable<AtelierHostFilePreviewProps['fileType']>;
  readonly supportsSourceToggle: boolean;
  readonly exemptFromSizeLimit?: boolean;
}

const MEDIA_EXTENSION_MAP: Readonly<Record<string, MediaDescriptor>> = Object.freeze({
  png: {
    kind: 'image',
    mimeType: 'image/png',
    label: 'PNG',
    previewFileType: 'image',
    supportsSourceToggle: false,
  },
  jpg: {
    kind: 'image',
    mimeType: 'image/jpeg',
    label: 'JPEG',
    previewFileType: 'image',
    supportsSourceToggle: false,
  },
  jpeg: {
    kind: 'image',
    mimeType: 'image/jpeg',
    label: 'JPEG',
    previewFileType: 'image',
    supportsSourceToggle: false,
  },
  gif: {
    kind: 'image',
    mimeType: 'image/gif',
    label: 'GIF',
    previewFileType: 'image',
    supportsSourceToggle: false,
  },
  webp: {
    kind: 'image',
    mimeType: 'image/webp',
    label: 'WebP',
    previewFileType: 'image',
    supportsSourceToggle: false,
  },
  bmp: {
    kind: 'image',
    mimeType: 'image/bmp',
    label: 'BMP',
    previewFileType: 'image',
    supportsSourceToggle: false,
  },
  ico: {
    kind: 'image',
    mimeType: 'image/x-icon',
    label: 'ICO',
    previewFileType: 'image',
    supportsSourceToggle: false,
  },
  avif: {
    kind: 'image',
    mimeType: 'image/avif',
    label: 'AVIF',
    previewFileType: 'image',
    supportsSourceToggle: false,
  },
  svg: {
    kind: 'svg',
    mimeType: 'image/svg+xml',
    label: 'SVG',
    previewFileType: 'image',
    supportsSourceToggle: true,
  },
  mp4: {
    kind: 'video',
    mimeType: 'video/mp4',
    label: 'MP4',
    previewFileType: 'video',
    supportsSourceToggle: false,
  },
  webm: {
    kind: 'video',
    mimeType: 'video/webm',
    label: 'WebM',
    previewFileType: 'video',
    supportsSourceToggle: false,
  },
  mov: {
    kind: 'video',
    mimeType: 'video/quicktime',
    label: 'MOV',
    previewFileType: 'video',
    supportsSourceToggle: false,
  },
  mp3: {
    kind: 'audio',
    mimeType: 'audio/mpeg',
    label: 'MP3',
    previewFileType: 'audio',
    supportsSourceToggle: false,
  },
  wav: {
    kind: 'audio',
    mimeType: 'audio/wav',
    label: 'WAV',
    previewFileType: 'audio',
    supportsSourceToggle: false,
  },
  ogg: {
    kind: 'audio',
    mimeType: 'audio/ogg',
    label: 'OGG',
    previewFileType: 'audio',
    supportsSourceToggle: false,
  },
  m4a: {
    kind: 'audio',
    mimeType: 'audio/mp4',
    label: 'M4A',
    previewFileType: 'audio',
    supportsSourceToggle: false,
  },
  flac: {
    kind: 'audio',
    mimeType: 'audio/flac',
    label: 'FLAC',
    previewFileType: 'audio',
    supportsSourceToggle: false,
  },
  pdf: {
    kind: 'pdf',
    mimeType: 'application/pdf',
    label: 'PDF',
    previewFileType: 'pdf',
    supportsSourceToggle: false,
  },
  docx: {
    kind: 'docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    label: 'DOCX',
    previewFileType: 'docx',
    supportsSourceToggle: false,
  },
  xlsx: {
    kind: 'spreadsheet',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    label: 'XLSX',
    previewFileType: 'xlsx',
    supportsSourceToggle: false,
  },
  xls: {
    kind: 'spreadsheet',
    mimeType: 'application/vnd.ms-excel',
    label: 'XLS',
    previewFileType: 'xls',
    supportsSourceToggle: false,
  },
  xlsm: {
    kind: 'spreadsheet',
    mimeType: 'application/vnd.ms-excel.sheet.macroEnabled.12',
    label: 'XLSM',
    previewFileType: 'xlsx',
    supportsSourceToggle: false,
  },
  ods: {
    kind: 'spreadsheet',
    mimeType: 'application/vnd.oasis.opendocument.spreadsheet',
    label: 'ODS',
    previewFileType: 'xlsx',
    supportsSourceToggle: false,
  },
  csv: {
    kind: 'csv',
    mimeType: 'text/csv',
    label: 'CSV',
    previewFileType: 'csv',
    supportsSourceToggle: true,
  },
  tsv: {
    kind: 'csv',
    mimeType: 'text/tab-separated-values',
    label: 'TSV',
    previewFileType: 'xlsx',
    supportsSourceToggle: true,
  },
  pptx: {
    kind: 'pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    label: 'PPTX',
    previewFileType: 'pptx',
    supportsSourceToggle: false,
    exemptFromSizeLimit: true,
  },
  rtf: {
    kind: 'docx',
    mimeType: 'application/rtf',
    label: 'RTF',
    previewFileType: 'rtf',
    supportsSourceToggle: false,
  },
  epub: {
    kind: 'pdf',
    mimeType: 'application/epub+zip',
    label: 'EPUB',
    previewFileType: 'epub',
    supportsSourceToggle: false,
  },
  zip: {
    kind: 'archive',
    mimeType: 'application/zip',
    label: 'ZIP',
    previewFileType: 'zip',
    supportsSourceToggle: false,
    exemptFromSizeLimit: true,
  },
  'tar.gz': {
    kind: 'archive',
    mimeType: 'application/gzip',
    label: 'TAR.GZ',
    previewFileType: 'zip',
    supportsSourceToggle: false,
    exemptFromSizeLimit: true,
  },
  tgz: {
    kind: 'archive',
    mimeType: 'application/gzip',
    label: 'TGZ',
    previewFileType: 'zip',
    supportsSourceToggle: false,
    exemptFromSizeLimit: true,
  },
  tar: {
    kind: 'archive',
    mimeType: 'application/x-tar',
    label: 'TAR',
    previewFileType: 'zip',
    supportsSourceToggle: false,
    exemptFromSizeLimit: true,
  },
});

const BINARY_FALLBACK_EXTENSIONS = new Set([
  'ppt',
  'doc',
  'rar',
  '7z',
  'gz',
  'bz2',
  'xz',
  'dmg',
  'pkg',
  'exe',
  'msi',
  'dll',
  'so',
  'dylib',
  'bin',
  'iso',
  'img',
  'apk',
  'ipa',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'sqlite',
  'sqlite3',
  'db3',
  'xlsb',
  'db',
  'wasm',
  'pyc',
  'class',
  'jar',
  'o',
  'a',
]);

export interface ClassifiedEditorFile {
  readonly kind: EditorFileKind;
  readonly isMedia: boolean;
  readonly isMarkdown: boolean;
  readonly supportsSourceToggle: boolean;
  readonly exemptFromSizeLimit: boolean;
  readonly mimeType: string;
  readonly label: string;
  readonly previewFileType?: AtelierHostFilePreviewProps['fileType'];
}

export interface EditorViewerOption {
  readonly id: string;
  readonly kind: 'media' | 'markdown' | 'markdown-split' | 'code' | 'custom';
  readonly customLabel?: string;
  readonly customViewer?: AtelierRegisteredFileViewer;
}

export function extractFileExtension(filePath: string): string {
  const normalized = filePath.replace(/\\/gu, '/');
  const name = normalized.slice(normalized.lastIndexOf('/') + 1);
  if (name.toLowerCase().endsWith('.tar.gz') && name.length > 7) {
    return 'tar.gz';
  }
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase();
}

export function classifyEditorFile(filePath: string): ClassifiedEditorFile {
  const ext = extractFileExtension(filePath);
  const descriptor = ext ? MEDIA_EXTENSION_MAP[ext] : undefined;
  if (!descriptor) {
    if (ext && BINARY_FALLBACK_EXTENSIONS.has(ext)) {
      return {
        kind: 'binary',
        isMedia: true,
        isMarkdown: false,
        supportsSourceToggle: false,
        exemptFromSizeLimit: true,
        mimeType: 'application/octet-stream',
        label: ext.toUpperCase(),
      };
    }
    const isMarkdown = ext === 'md' || ext === 'markdown' || ext === 'mdx';
    return {
      kind: 'code',
      isMedia: false,
      isMarkdown,
      supportsSourceToggle: false,
      exemptFromSizeLimit: false,
      mimeType: isMarkdown ? 'text/markdown' : 'text/plain',
      label: ext ? ext.toUpperCase() : 'TEXT',
    };
  }
  return {
    kind: descriptor.kind,
    isMedia: true,
    isMarkdown: false,
    supportsSourceToggle: descriptor.supportsSourceToggle,
    exemptFromSizeLimit: Boolean(descriptor.exemptFromSizeLimit),
    mimeType: descriptor.mimeType,
    label: descriptor.label,
    previewFileType: descriptor.previewFileType,
  };
}

export function resolveAvailableViewers(
  filePath: string,
  customViewers: readonly AtelierRegisteredFileViewer[],
): readonly EditorViewerOption[] {
  const info = classifyEditorFile(filePath);
  const customOptions: EditorViewerOption[] = customViewers.map((viewer) => ({
    id: viewer.id,
    kind: 'custom',
    customLabel: viewer.label,
    customViewer: viewer,
  }));

  const binary = customOptions.filter((option) => option.customViewer?.binary);
  if (binary.length) {
    const others = customOptions.filter((option) => !option.customViewer?.binary);
    return [
      ...binary,
      ...(info.isMedia
        ? [{ id: BUILTIN_VIEWER_MEDIA, kind: 'media' as const }]
        : [{ id: BUILTIN_VIEWER_CODE, kind: 'code' as const }]),
      ...others,
    ];
  }
  if (info.supportsSourceToggle) {
    return [
      { id: BUILTIN_VIEWER_MEDIA, kind: 'media' },
      ...customOptions,
      { id: BUILTIN_VIEWER_CODE, kind: 'code' },
    ];
  }
  if (info.isMedia) {
    return [{ id: BUILTIN_VIEWER_MEDIA, kind: 'media' }, ...customOptions];
  }
  if (info.isMarkdown) {
    return [
      { id: BUILTIN_VIEWER_CODE, kind: 'code' },
      { id: BUILTIN_VIEWER_MARKDOWN_SPLIT, kind: 'markdown-split' },
      { id: BUILTIN_VIEWER_MARKDOWN, kind: 'markdown' },
      ...customOptions,
    ];
  }
  return [
    ...customOptions.filter((v) => v.customViewer?.editableText),
    { id: BUILTIN_VIEWER_CODE, kind: 'code' },
    ...customOptions.filter((v) => !v.customViewer?.editableText),
  ];
}

export function resolveActiveViewerId(params: {
  readonly availableViewers: readonly EditorViewerOption[];
  readonly tabOverrideId: string | null | undefined;
  readonly preferredViewerId: string | null | undefined;
}): string {
  const { availableViewers, tabOverrideId, preferredViewerId } = params;
  if (tabOverrideId && availableViewers.some((viewer) => viewer.id === tabOverrideId)) {
    return tabOverrideId;
  }
  if (preferredViewerId && availableViewers.some((viewer) => viewer.id === preferredViewerId)) {
    return preferredViewerId;
  }
  return availableViewers[0]?.id ?? BUILTIN_VIEWER_CODE;
}

export function shouldRenderMediaPreview(filePath: string, svgViewMode: SvgViewMode): boolean {
  const info = classifyEditorFile(filePath);
  if (!info.isMedia) return false;
  if (info.supportsSourceToggle && svgViewMode === 'source') return false;
  return true;
}

export function buildRawProjectFileUrl(
  projectId: string | null | undefined,
  filePath: string,
  reloadNonce = 0,
): string | null {
  const trimmedPath = filePath.trim();
  if (!projectId || !trimmedPath || trimmedPath.startsWith('@external/')) {
    return null;
  }
  const params = new URLSearchParams({ path: trimmedPath });
  if (reloadNonce > 0) {
    params.set('v', String(reloadNonce));
  }
  return `/api/projects/${encodeURIComponent(projectId)}/files/raw?${params.toString()}`;
}

export function isOversizedMediaFile(sizeBytes: number): boolean {
  return Number.isFinite(sizeBytes) && sizeBytes > MAX_INLINE_MEDIA_PREVIEW_BYTES;
}
