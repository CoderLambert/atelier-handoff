/**
 * @file 提供代码工作台 Markdown 分屏实时预览的阈值判定与三态切换纯函数。
 * @implementation 定义 512 KiB（UTF-8 字节）大文件手动刷新保护阈值与 180ms 去抖常量，并计算预览/分屏快捷键的目标查看器 ID。
 * @updated 2026-12-30T08:16:00-08:00
 */
import {
  BUILTIN_VIEWER_CODE,
  BUILTIN_VIEWER_MARKDOWN,
  BUILTIN_VIEWER_MARKDOWN_SPLIT,
} from '../media-preview-utils';

export const MARKDOWN_SPLIT_LARGE_FILE_BYTES = 512 * 1024;
export const MARKDOWN_SPLIT_DEBOUNCE_MS = 180;

const utf8Encoder = new TextEncoder();

export function shouldUseManualMarkdownPreview(content: string): boolean {
  return utf8Encoder.encode(content).byteLength > MARKDOWN_SPLIT_LARGE_FILE_BYTES;
}

export function resolveMarkdownToggleTarget(
  currentViewerId: string,
  target: 'preview' | 'split',
): string {
  if (target === 'split') {
    return currentViewerId === BUILTIN_VIEWER_MARKDOWN_SPLIT
      ? BUILTIN_VIEWER_CODE
      : BUILTIN_VIEWER_MARKDOWN_SPLIT;
  }
  return currentViewerId === BUILTIN_VIEWER_MARKDOWN
    ? BUILTIN_VIEWER_CODE
    : BUILTIN_VIEWER_MARKDOWN;
}
