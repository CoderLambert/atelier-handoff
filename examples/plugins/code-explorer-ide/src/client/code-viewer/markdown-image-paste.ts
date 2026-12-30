/**
 * @file Markdown 编辑器剪贴板图片粘贴目标路径生成与二进制编码工具。
 * @implementation 将剪贴板图片 MIME 映射为安全扩展名，生成当前 Markdown 同级 assets/ 目录下的唯一文件名与相对引用路径，并提供分块安全的 Base64 转换。
 * @updated 2026-12-30T10:08:00-08:00
 */

export interface PastedImageTarget {
  readonly workspacePath: string;
  readonly markdownPath: string;
  readonly alt: string;
}

const IMAGE_MIME_TO_EXT: Readonly<Record<string, string>> = Object.freeze({
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
});

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatTimestamp(ms: number): string {
  const d = new Date(ms);
  return [
    d.getUTCFullYear(),
    pad2(d.getUTCMonth() + 1),
    pad2(d.getUTCDate()),
    '-',
    pad2(d.getUTCHours()),
    pad2(d.getUTCMinutes()),
    pad2(d.getUTCSeconds()),
  ].join('');
}

function sanitizeAltFromFileName(fileName: string | undefined): string {
  if (!fileName) return 'image';
  const base = fileName.replace(/^.*[\\/]/u, '').replace(/\.[^.]+$/u, '');
  const cleaned = base
    .replace(/[\[\]()<>\\\r\n\t]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!cleaned || /^image$/iu.test(cleaned)) return 'image';
  return cleaned.slice(0, 64);
}

/**
 * 为当前正在编辑的 Markdown 文件生成粘贴图片的落盘路径与 Markdown 引用语法参数。
 */
export function buildPastedImageTarget(
  currentFilePath: string,
  mimeType: string,
  originalFileName?: string,
  nowMs: number = Date.now(),
  suffix?: string,
): PastedImageTarget | null {
  const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  const ext = IMAGE_MIME_TO_EXT[normalizedMime];
  if (!ext) return null;

  const normalizedCurrent = currentFilePath.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
  const slashIdx = normalizedCurrent.lastIndexOf('/');
  const parentDir = slashIdx >= 0 ? normalizedCurrent.slice(0, slashIdx) : '';
  const token = suffix ?? Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  const fileName = `pasted-${formatTimestamp(nowMs)}-${token}.${ext}`;
  const workspacePath = parentDir ? `${parentDir}/assets/${fileName}` : `assets/${fileName}`;

  return {
    workspacePath,
    markdownPath: `./assets/${fileName}`,
    alt: sanitizeAltFromFileName(originalFileName),
  };
}
