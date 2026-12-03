/**
 * @file 将常规 Markdown 文本安全转换为 Telegram HTML 子集。
 * @implementation 优先保护代码块与行内代码，转义特殊字符并转换标题、加粗、斜体、删除线、链接与引用，确保解析安全。
 * @updated 2026-12-02T22:18:00-06:00
 */

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function formatTelegramHtml(markdown: string): string {
  const placeholders: string[] = [];
  const stash = (html: string) => {
    const index = placeholders.length;
    placeholders.push(html);
    return `\u0000TGPH${index}\u0000`;
  };

  let text = markdown.replace(/\r\n?/g, '\n');

  // 1. Fenced code blocks: ```lang\n...\n```
  text = text.replace(/```[^\n`]*\n([\s\S]*?)```/g, (_match, code: string) => {
    const trimmed = code.endsWith('\n') ? code.slice(0, -1) : code;
    return stash(`<pre><code>${escapeHtml(trimmed)}</code></pre>`);
  });

  // 2. Inline code: `code`
  text = text.replace(/`([^`\n]+)`/g, (_match, code: string) => {
    return stash(`<code>${escapeHtml(code)}</code>`);
  });

  // 3. Escape remaining HTML characters
  text = escapeHtml(text);

  // 4. Markdown links: [label](https://...)
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_match, label: string, url: string) => {
    return stash(`<a href="${url.replace(/"/g, '&quot;')}">${label}</a>`);
  });

  // 5. Line-level headings & blockquotes
  const lines = text.split('\n').map((line) => {
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    if (heading) return `<b>${heading[1]}</b>`;
    const quote = /^&gt;\s?(.*)$/.exec(line);
    if (quote) return `<blockquote>${quote[1]}</blockquote>`;
    return line;
  });
  text = lines.join('\n');

  // Merge adjacent blockquotes into one block
  text = text.replace(/<\/blockquote>\n<blockquote>/g, '\n');

  // 6. Inline emphasis: **bold**, ~~strike~~, *italic*
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  text = text.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
  text = text.replace(/(^|[\s(>])\*([^*\n]+)\*(?=$|[\s)<.,!?;:])/g, '$1<i>$2</i>');

  // 7. Restore stashed HTML blocks
  return text.replace(/\u0000TGPH(\d+)\u0000/g, (_match, index: string) => {
    return placeholders[Number(index)] ?? '';
  });
}
