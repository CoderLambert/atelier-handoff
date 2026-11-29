/**
 * @file 解析 Chromium 扩展清单与本地化消息的 JSON 文本。
 * @implementation 在内存中规范化 Chromium 允许的注释和字符串语法，再做 JSON 结构校验；不执行或重写扩展文件。
 * @updated 2026-11-29T16:09:02+08:00
 */

// Match complete strings before comments so URLs, escaped quotes, and comment-like
// text inside strings are never treated as comments. A bare quote or slash is invalid.
const extensionTokens = /"(?:[^"\\]|\\[\s\S])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\/|["/]/gu;
const extensionStringSyntax = /\\x([0-9a-fA-F]{2})|\\[\s\S]|[\r\n]/gu;

export function parseExtensionJson(source: string): unknown {
  const parts: string[] = [];
  let end = 0;
  // Consume matches lazily to stop at the first malformed token (e.g. an
  // unclosed block comment) rather than scan the rest of the file repeatedly.
  for (const { 0: token, index: offset } of source.matchAll(extensionTokens)) {
    if (token.length === 1) throw new SyntaxError(`Invalid extension JSON token at ${offset}.`);
    parts.push(source.slice(end, offset));
    end = offset + token.length;
    if (token.startsWith('/')) {
      // Keep a separator: e.g. 1/* comment */2 is not the number 12.
      parts.push(' ');
      continue;
    }

    const normalized = token.replace(extensionStringSyntax, (escape, hex?: string) => {
      if (hex !== undefined) return `\\u00${hex}`;
      if (escape === '\r') return '\\r';
      if (escape === '\n') return '\\n';
      return escape;
    });
    const value: unknown = JSON.parse(normalized);
    // With Unicode matching, a valid surrogate pair is a single code point.
    if (typeof value !== 'string' || /[\uD800-\uDFFF]/u.test(value)) {
      throw new SyntaxError(`Invalid extension JSON string at ${offset}.`);
    }
    parts.push(normalized);
  }
  parts.push(source.slice(end));
  return JSON.parse(parts.join(''));
}
