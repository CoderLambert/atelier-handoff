/**
 * @file 提供 Code Explorer IDE 媒体/二进制文件类型分流、SVG 预览/源码模式判定与原始流 URL 构造工具。
 * @implementation 按扩展名精确识别图片、SVG、视频、音频与 PDF 文件，确保非文本媒体跳过 Monaco 挂载并直连受控 /files/raw 端点。
 * @updated 2026-12-22T18:30:00-08:00
 */
import type { AtelierHostFilePreviewProps } from '@atelier/plugin-sdk';

export type EditorFileKind = 'code' | 'image' | 'svg' | 'video' | 'audio' | 'pdf';
export type SvgViewMode = 'preview' | 'source';

export const MAX_INLINE_MEDIA_PREVIEW_BYTES = 100 * 1024 * 1024;

interface MediaDescriptor {
  readonly kind: Exclude<EditorFileKind, 'code'>;
  readonly mimeType: string;
  readonly label: string;
  readonly previewFileType: NonNullable<AtelierHostFilePreviewProps['fileType']>;
  readonly supportsSourceToggle: boolean;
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
});

export interface ClassifiedEditorFile {
  readonly kind: EditorFileKind;
  readonly isMedia: boolean;
  readonly supportsSourceToggle: boolean;
  readonly mimeType: string;
  readonly label: string;
  readonly previewFileType?: AtelierHostFilePreviewProps['fileType'];
}

function extractExtension(filePath: string): string {
  const normalized = filePath.replace(/\\/gu, '/');
  const name = normalized.slice(normalized.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase();
}

export function classifyEditorFile(filePath: string): ClassifiedEditorFile {
  const ext = extractExtension(filePath);
  const descriptor = ext ? MEDIA_EXTENSION_MAP[ext] : undefined;
  if (!descriptor) {
    return {
      kind: 'code',
      isMedia: false,
      supportsSourceToggle: false,
      mimeType: 'text/plain',
      label: ext ? ext.toUpperCase() : 'TEXT',
    };
  }
  return {
    kind: descriptor.kind,
    isMedia: true,
    supportsSourceToggle: descriptor.supportsSourceToggle,
    mimeType: descriptor.mimeType,
    label: descriptor.label,
    previewFileType: descriptor.previewFileType,
  };
}

export function shouldRenderMediaPreview(
  filePath: string,
  svgViewMode: SvgViewMode,
): boolean {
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
