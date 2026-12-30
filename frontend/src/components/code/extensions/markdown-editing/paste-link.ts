/**
 * @file 提供 Markdown 选中文本粘贴 URL 自动转为链接的纯函数。
 * @implementation 仅放行单行安全 http/https 链接，自动跳过空选区、已是 URL 或已是 Markdown 链接的文本，避免误改或协议注入。
 * @updated 2026-12-30T08:08:00-08:00
 */

const SAFE_HTTP_URL_RE = /^https?:\/\/[^\s<>()]+$/iu;
const MARKDOWN_LINK_RE = /^\[[^\]]+\]\([^)]+\)$/u;

function isSafeHttpUrl(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || /[\r\n]/u.test(trimmed)) return false;
  if (!SAFE_HTTP_URL_RE.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function computeSmartUrlPaste(selectedText: string, pastedText: string): string | null {
  const trimmedSelected = selectedText.trim();
  const trimmedPasted = pastedText.trim();
  if (!trimmedSelected || /[\r\n]/u.test(trimmedSelected)) return null;
  if (!isSafeHttpUrl(trimmedPasted)) return null;
  if (isSafeHttpUrl(trimmedSelected)) return null;
  if (MARKDOWN_LINK_RE.test(trimmedSelected)) return null;

  const escapedLabel = selectedText.replace(/\[/gu, '\\[').replace(/\]/gu, '\\]');
  return `[${escapedLabel}](${trimmedPasted})`;
}
