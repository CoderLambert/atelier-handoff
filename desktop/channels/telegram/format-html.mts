/**
 * @file 基于 markdown-it 将标准 Markdown 转换为 Telegram 富文本 HTML 子集，并提供富文本特征检测。
 * @implementation 使用 markdown-it Token AST 精准渲染标题、强调、代码块语言高亮、列表、引用、分隔线与移动端友好表格。
 * @updated 2026-12-02T23:14:00-06:00
 */
import MarkdownIt from 'markdown-it';
const md = new MarkdownIt({
  html: false,
  linkify: false,
  breaks: true,
});

type Token = ReturnType<typeof md.parse>[number];

const RICH_MARKDOWN_PATTERNS = [
  /^\s*\|?\s*:?-{2,}:?\s*\|/m,
  /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/m,
  /^#{1,6}\s+\S/m,
  /```/,
  /^>\s+\S/m,
  /^\s*(?:[-*+]|\d+\.)\s+\S/m,
  /\*\*[^*\n]+\*\*/,
  /`[^`\n]+`/,
  /\[[^\]]+\]\(https?:\/\/[^\s)]+\)/,
  /~~[^~\n]+~~/,
];

export function hasRichMarkdown(text: string): boolean {
  return RICH_MARKDOWN_PATTERNS.some((pattern) => pattern.test(text));
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(text: string): string {
  return escapeHtml(text).replace(/"/g, '&quot;');
}

function isSafeUrl(href: string): boolean {
  return /^(?:https?:\/\/|tg:\/\/|mailto:)/i.test(href);
}

function renderInline(tokens: Token[] | null | undefined): string {
  if (!tokens || tokens.length === 0) return '';
  let out = '';
  const openLinks: boolean[] = [];

  for (const token of tokens) {
    switch (token.type) {
      case 'text':
      case 'html_inline':
        out += escapeHtml(token.content);
        break;
      case 'code_inline':
        out += `<code>${escapeHtml(token.content)}</code>`;
        break;
      case 'softbreak':
      case 'hardbreak':
        out += '\n';
        break;
      case 'strong_open':
        out += '<b>';
        break;
      case 'strong_close':
        out += '</b>';
        break;
      case 'em_open':
        out += '<i>';
        break;
      case 'em_close':
        out += '</i>';
        break;
      case 's_open':
        out += '<s>';
        break;
      case 's_close':
        out += '</s>';
        break;
      case 'link_open': {
        const href = String(token.attrGet('href') ?? '');
        if (isSafeUrl(href)) {
          out += `<a href="${escapeAttr(href)}">`;
          openLinks.push(true);
        } else {
          openLinks.push(false);
        }
        break;
      }
      case 'link_close':
        if (openLinks.pop()) out += '</a>';
        break;
      case 'image': {
        const alt = token.content || renderInline(token.children);
        const src = String(token.attrGet('src') ?? '');
        out += isSafeUrl(src)
          ? `<a href="${escapeAttr(src)}">${escapeHtml(alt || src)}</a>`
          : escapeHtml(alt);
        break;
      }
      default:
        if (token.children && token.children.length > 0) {
          out += renderInline(token.children);
        } else if (token.content) {
          out += escapeHtml(token.content);
        }
        break;
    }
  }

  return out;
}

function wrapBoldIfNeeded(cellHtml: string): string {
  const trimmed = cellHtml.trim();
  if (!trimmed) return '';
  if (/^<b>[\s\S]*<\/b>$/.test(trimmed)) return trimmed;
  return `<b>${trimmed}</b>`;
}

function renderTable(tokens: Token[], startIndex: number): { html: string; nextIndex: number } {
  const headers: string[] = [];
  const rows: string[][] = [];
  let inHead = false;
  let currentRow: string[] = [];
  let i = startIndex + 1;

  for (; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    if (token.type === 'table_close') break;
    if (token.type === 'thead_open') inHead = true;
    else if (token.type === 'thead_close') inHead = false;
    else if (token.type === 'tr_open') currentRow = [];
    else if (token.type === 'tr_close') {
      if (inHead) headers.push(...currentRow);
      else if (currentRow.some((cell) => cell.length > 0)) rows.push(currentRow);
    } else if (token.type === 'inline') {
      currentRow.push(renderInline(token.children).trim());
    }
  }

  const lines: string[] = [];
  const colCount = Math.max(headers.length, ...rows.map((r) => r.length), 0);

  if (colCount <= 2) {
    for (const row of rows) {
      const key = wrapBoldIfNeeded(row[0] ?? '');
      const value = (row[1] ?? '').trim();
      if (key && value) lines.push(`• ${key}：${value}`);
      else if (key || value) lines.push(`• ${key || value}`);
    }
  } else {
    for (const row of rows) {
      const title = wrapBoldIfNeeded(row[0] ?? '');
      if (title) lines.push(`• ${title}`);
      for (let col = 1; col < row.length; col += 1) {
        const value = (row[col] ?? '').trim();
        if (!value) continue;
        const label = (headers[col] ?? '').trim();
        lines.push(label ? `  ${label}：${value}` : `  ${value}`);
      }
    }
  }

  const body = lines.join('\n');
  return { html: body ? `${body}\n\n` : '', nextIndex: i };
}

function renderBlocks(tokens: Token[]): string {
  const parts: string[] = [];
  const listStack: Array<{ ordered: boolean; index: number }> = [];
  let inBlockquote = false;
  let quoteLines: string[] = [];

  const emit = (chunk: string) => {
    if (inBlockquote) quoteLines.push(chunk);
    else parts.push(chunk);
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;

    switch (token.type) {
      case 'heading_open': {
        const inline = tokens[i + 1];
        const content = inline?.type === 'inline' ? renderInline(inline.children).trim() : '';
        if (content) emit(`<b>${content}</b>\n\n`);
        i += 2;
        break;
      }
      case 'paragraph_open': {
        const inline = tokens[i + 1];
        const content = inline?.type === 'inline' ? renderInline(inline.children) : '';
        if (listStack.length > 0) {
          emit(content);
        } else if (inBlockquote) {
          emit(content);
        } else if (content) {
          emit(`${content}\n\n`);
        }
        i += 2;
        break;
      }
      case 'blockquote_open':
        inBlockquote = true;
        quoteLines = [];
        break;
      case 'blockquote_close': {
        inBlockquote = false;
        const inner = quoteLines.join('\n').trim();
        if (inner) parts.push(`<blockquote>${inner}</blockquote>\n\n`);
        quoteLines = [];
        break;
      }
      case 'bullet_list_open':
        listStack.push({ ordered: false, index: 0 });
        break;
      case 'ordered_list_open': {
        const start = Number(token.attrGet('start') ?? '1');
        listStack.push({ ordered: true, index: Number.isFinite(start) ? start - 1 : 0 });
        break;
      }
      case 'bullet_list_close':
      case 'ordered_list_close':
        listStack.pop();
        if (listStack.length === 0) emit('\n');
        break;
      case 'list_item_open': {
        const top = listStack[listStack.length - 1];
        const indent = '  '.repeat(Math.max(0, listStack.length - 1));
        if (top) {
          top.index += 1;
          const prefix = top.ordered ? `${top.index}. ` : '• ';
          emit(`${indent}${prefix}`);
        }
        break;
      }
      case 'list_item_close':
        emit('\n');
        break;
      case 'fence':
      case 'code_block': {
        const rawCode = token.content.endsWith('\n') ? token.content.slice(0, -1) : token.content;
        const lang = token.type === 'fence' ? (token.info.trim().split(/\s+/)[0] ?? '') : '';
        const safeLang = /^[a-zA-Z0-9_+#.-]+$/.test(lang) ? lang : '';
        const openTag = safeLang
          ? `<pre><code class="language-${escapeAttr(safeLang)}">`
          : '<pre><code>';
        emit(`${openTag}${escapeHtml(rawCode)}</code></pre>\n\n`);
        break;
      }
      case 'hr':
        emit('──────────\n\n');
        break;
      case 'table_open': {
        const rendered = renderTable(tokens, i);
        emit(rendered.html);
        i = rendered.nextIndex;
        break;
      }
      case 'html_block': {
        const content = token.content.trim();
        if (content) emit(`${escapeHtml(content)}\n\n`);
        break;
      }
      default:
        break;
    }
  }

  return parts
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function formatTelegramHtml(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, '\n');
  const tokens = md.parse(normalized, {});
  return renderBlocks(tokens);
}
