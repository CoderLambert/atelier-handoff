/**
 * @file Code Explorer IDE 代码选区/行号引用格式化纯函数（用于一键回填到当前对话输入框）。
 * @implementation 生成统一的 `@path:L11-L25`（或 `@path:L11`）引用格式，带安全长度截断与 Markdown 代码围栏，确保粘贴进会话输入框清晰可读。
 * @updated 2026-12-21T00:37:00-08:00
 */

export interface CodeChatReferenceInput {
  readonly path: string;
  readonly startLine: number;
  readonly endLine?: number;
  readonly snippet?: string;
  readonly language?: string;
  readonly maxSnippetChars?: number;
}

export function formatCodeReferenceForChat(input: CodeChatReferenceInput): string {
  const cleanPath = input.path.trim().replace(/^\/+/u, '');
  const start = Math.max(1, Math.trunc(input.startLine || 1));
  const rawEnd = input.endLine !== undefined ? Math.max(start, Math.trunc(input.endLine)) : start;
  const loc = rawEnd > start ? `${cleanPath}:L${start}-L${rawEnd}` : `${cleanPath}:L${start}`;
  const header = `\`@${loc}\``;

  const rawSnippet = (input.snippet ?? '').replace(/\r\n/gu, '\n').trimEnd();
  if (!rawSnippet.trim()) {
    return header;
  }

  const cap = Math.max(200, input.maxSnippetChars ?? 2400);
  const body =
    rawSnippet.length > cap ? `${rawSnippet.slice(0, cap)}\n// ... (truncated)` : rawSnippet;
  const lang = (input.language || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_+-]/gu, '');
  const fence = body.includes('```') ? '~~~~' : '```';
  return `${header}\n${fence}${lang}\n${body}\n${fence}`;
}
