/**
 * @file 压缩包与 PPTX 预览纯函数工具（端点派生、目录树构建、条目分类与缩放边界）。
 * @implementation 从只读 `/api/projects/:projectId/files/raw` URL 安全派生 archive/entry/pptx 端点，并将扁平条目列表整理为排序目录树，避免前端预览组件间循环依赖。
 * @updated 2026-12-22T23:35:00-08:00
 */

export interface ArchiveEntryItem {
  readonly path: string;
  readonly name: string;
  readonly isDirectory: boolean;
  readonly size: number;
  readonly compressedSize?: number;
  readonly mtimeMs?: number;
}

export interface ArchiveListingResponse {
  readonly format: 'zip' | 'tar.gz' | 'tar';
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

export interface PptxDeckResponse {
  readonly totalSize: number;
  readonly slideCount: number;
  readonly truncated: boolean;
  readonly slideWidth?: number;
  readonly slideHeight?: number;
  readonly pdfAvailable?: boolean;
  readonly slides: readonly PptxSlideItem[];
}

export interface ArchiveTreeNode {
  readonly name: string;
  readonly path: string;
  readonly kind: 'dir' | 'file';
  readonly size: number;
  readonly children: readonly ArchiveTreeNode[];
}

export type ArchiveEntryPreviewKind =
  | 'markdown'
  | 'image'
  | 'svg'
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'text'
  | 'binary';

export const ARCHIVE_INLINE_TEXT_MAX_BYTES = 1 * 1024 * 1024;
export const PPTX_MIN_ZOOM = 0.5;
export const PPTX_MAX_ZOOM = 2.0;

const RAW_FILE_PATH_RE = /^(\/api\/projects\/[^/]+\/files)\/raw$/u;

function parseRawFileEndpoint(rawUrl: string): {
  readonly prefix: string;
  readonly params: URLSearchParams;
  readonly originPrefix: string;
} | null {
  if (!rawUrl) return null;
  try {
    const isRelative = rawUrl.startsWith('/');
    const parsed = new URL(rawUrl, 'http://atelier.local');
    const match = RAW_FILE_PATH_RE.exec(parsed.pathname);
    if (!match?.[1]) return null;
    if (!parsed.searchParams.get('path')) return null;
    return {
      prefix: match[1],
      params: new URLSearchParams(parsed.searchParams),
      originPrefix: isRelative ? '' : parsed.origin,
    };
  } catch {
    return null;
  }
}

export function deriveProjectArchiveListUrl(rawUrl: string): string | null {
  const parsed = parseRawFileEndpoint(rawUrl);
  if (!parsed) return null;
  return `${parsed.originPrefix}${parsed.prefix}/archive?${parsed.params.toString()}`;
}

export function deriveProjectArchiveEntryUrl(rawUrl: string, entryPath: string): string | null {
  const parsed = parseRawFileEndpoint(rawUrl);
  if (!parsed || !entryPath) return null;
  parsed.params.set('entry', entryPath);
  return `${parsed.originPrefix}${parsed.prefix}/archive/entry?${parsed.params.toString()}`;
}

export function deriveProjectPptxUrl(rawUrl: string): string | null {
  const parsed = parseRawFileEndpoint(rawUrl);
  if (!parsed) return null;
  return `${parsed.originPrefix}${parsed.prefix}/pptx?${parsed.params.toString()}`;
}

export function deriveProjectPptxPdfUrl(rawUrl: string): string | null {
  const parsed = parseRawFileEndpoint(rawUrl);
  if (!parsed) return null;
  return `${parsed.originPrefix}${parsed.prefix}/pptx/pdf?${parsed.params.toString()}`;
}

interface MutableTreeNode {
  name: string;
  path: string;
  kind: 'dir' | 'file';
  size: number;
  childrenMap: Map<string, MutableTreeNode>;
}

function finalizeTreeNodes(map: Map<string, MutableTreeNode>): ArchiveTreeNode[] {
  const nodes = Array.from(map.values()).sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });
  return nodes.map((node) => ({
    name: node.name,
    path: node.path,
    kind: node.kind,
    size: node.size,
    children: finalizeTreeNodes(node.childrenMap),
  }));
}

export function buildArchiveTree(entries: readonly ArchiveEntryItem[]): readonly ArchiveTreeNode[] {
  const root = new Map<string, MutableTreeNode>();

  for (const entry of entries) {
    const segments = entry.path.split('/').filter(Boolean);
    if (segments.length === 0) continue;

    let currentMap = root;
    let currentPath = '';
    for (let i = 0; i < segments.length; i += 1) {
      const segment = segments[i];
      if (!segment) continue;
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      const isLast = i === segments.length - 1;
      const kind: 'dir' | 'file' = isLast ? (entry.isDirectory ? 'dir' : 'file') : 'dir';

      let existing = currentMap.get(segment);
      if (!existing) {
        existing = {
          name: segment,
          path: currentPath,
          kind,
          size: isLast ? entry.size : 0,
          childrenMap: new Map(),
        };
        currentMap.set(segment, existing);
      } else if (isLast && !entry.isDirectory) {
        existing.kind = 'file';
        existing.size = entry.size;
      }
      currentMap = existing.childrenMap;
    }
  }

  return finalizeTreeNodes(root);
}

export function filterArchiveEntries(
  entries: readonly ArchiveEntryItem[],
  query: string,
): readonly ArchiveEntryItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return entries;
  return entries.filter((entry) => entry.path.toLowerCase().includes(normalized));
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif']);
const MARKDOWN_EXTS = new Set(['md', 'markdown', 'mdx']);
const XLSX_EXTS = new Set(['xlsx', 'xls', 'xlsm', 'ods', 'tsv']);
const TEXT_EXTS = new Set([
  'txt',
  'text',
  'log',
  'json',
  'jsonc',
  'jsonl',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'env',
  'xml',
  'csv',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'mts',
  'cts',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'swift',
  'c',
  'h',
  'cc',
  'cpp',
  'hpp',
  'cs',
  'php',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'sql',
  'graphql',
  'gql',
  'proto',
  'dockerfile',
  'makefile',
  'gitignore',
  'editorconfig',
  'vue',
  'svelte',
  'astro',
  'tf',
  'lua',
  'r',
  'dart',
  'ex',
  'exs',
  'erl',
  'scala',
  'clj',
  'hs',
  'ml',
  'zig',
  'nim',
]);

const TEXT_FILENAMES = new Set([
  'readme',
  'license',
  'makefile',
  'dockerfile',
  'procfile',
  'gemfile',
  'rakefile',
  'cmakelists.txt',
  '.gitignore',
  '.gitattributes',
  '.npmrc',
  '.nvmrc',
  '.env',
]);

export function classifyArchiveEntryPreviewKind(entryPath: string): ArchiveEntryPreviewKind {
  const base = (entryPath.split('/').pop() ?? entryPath).toLowerCase();
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot + 1) : '';

  if (ext === 'svg') return 'svg';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (XLSX_EXTS.has(ext)) return 'xlsx';
  if (MARKDOWN_EXTS.has(ext)) return 'markdown';
  if (TEXT_EXTS.has(ext) || TEXT_FILENAMES.has(base)) return 'text';
  return 'binary';
}

export function formatArchiveSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function clampPptxZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(PPTX_MAX_ZOOM, Math.max(PPTX_MIN_ZOOM, Math.round(value * 100) / 100));
}

export async function extractHttpErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      readonly error?: { readonly message?: string } | string;
      readonly message?: string;
    };
    if (typeof body.error === 'string' && body.error.trim()) return body.error.trim();
    if (
      body.error &&
      typeof body.error === 'object' &&
      typeof body.error.message === 'string' &&
      body.error.message.trim()
    ) {
      return body.error.message.trim();
    }
    if (typeof body.message === 'string' && body.message.trim()) return body.message.trim();
  } catch {
    // Non-JSON error body; fall back to HTTP status.
  }
  return `HTTP ${response.status}`;
}
