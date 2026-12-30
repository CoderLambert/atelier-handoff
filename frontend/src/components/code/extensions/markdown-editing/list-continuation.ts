/**
 * @file 提供 Markdown 列表与引用块的回车智能续写、空项退出及 Tab 缩进纯函数。
 * @implementation 支持无序列表（-、*、+）、有序列表（自动递增）、任务列表（- [ ]/- [x] 续写为未勾选）与嵌套引用（>），全部返回最小编辑指令供 Monaco 原子提交。
 * @updated 2026-12-30T08:08:00-08:00
 */

export type MarkdownEnterResult =
  | {
      readonly kind: 'continue';
      readonly insertText: string;
    }
  | {
      readonly kind: 'exit';
      readonly replaceStartColumn: number;
      readonly replaceEndColumn: number;
      readonly replaceText: '';
    };

export interface MarkdownIndentResult {
  readonly replaceStartColumn: number;
  readonly replaceEndColumn: number;
  readonly replaceText: string;
  readonly columnDelta: number;
}

const TASK_LIST_RE = /^(\s*)([-*+])\s+\[([ xX])\](\s+)(.*)$/u;
const UNORDERED_LIST_RE = /^(\s*)([-*+])(\s+)(.*)$/u;
const ORDERED_LIST_RE = /^(\s*)(\d+)([.)])(\s+)(.*)$/u;
const BLOCKQUOTE_RE = /^(\s*(?:>\s*)+)(.*)$/u;
const ANY_LIST_ITEM_RE = /^(\s*)(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/u;

export function computeMarkdownEnterContinuation(
  lineText: string,
  cursorColumn: number,
): MarkdownEnterResult | null {
  const taskMatch = TASK_LIST_RE.exec(lineText);
  if (taskMatch) {
    const indent = taskMatch[1] ?? '';
    const bullet = taskMatch[2] ?? '-';
    const spacing = taskMatch[4] ?? ' ';
    const content = taskMatch[5] ?? '';
    const prefixLength = indent.length + bullet.length + 1 + 3 + spacing.length;
    if (cursorColumn - 1 < prefixLength) return null;
    if (content.trim().length === 0) {
      return {
        kind: 'exit',
        replaceStartColumn: 1,
        replaceEndColumn: lineText.length + 1,
        replaceText: '',
      };
    }
    return {
      kind: 'continue',
      insertText: `\n${indent}${bullet} [ ] `,
    };
  }

  const orderedMatch = ORDERED_LIST_RE.exec(lineText);
  if (orderedMatch) {
    const indent = orderedMatch[1] ?? '';
    const numStr = orderedMatch[2] ?? '1';
    const delim = orderedMatch[3] ?? '.';
    const spacing = orderedMatch[4] ?? ' ';
    const content = orderedMatch[5] ?? '';
    const prefixLength = indent.length + numStr.length + delim.length + spacing.length;
    if (cursorColumn - 1 < prefixLength) return null;
    if (content.trim().length === 0) {
      return {
        kind: 'exit',
        replaceStartColumn: 1,
        replaceEndColumn: lineText.length + 1,
        replaceText: '',
      };
    }
    const nextNum = Number.parseInt(numStr, 10) + 1;
    return {
      kind: 'continue',
      insertText: `\n${indent}${nextNum}${delim} `,
    };
  }

  const unorderedMatch = UNORDERED_LIST_RE.exec(lineText);
  if (unorderedMatch) {
    const indent = unorderedMatch[1] ?? '';
    const bullet = unorderedMatch[2] ?? '-';
    const spacing = unorderedMatch[3] ?? ' ';
    const content = unorderedMatch[4] ?? '';
    const prefixLength = indent.length + bullet.length + spacing.length;
    if (cursorColumn - 1 < prefixLength) return null;
    if (content.trim().length === 0) {
      return {
        kind: 'exit',
        replaceStartColumn: 1,
        replaceEndColumn: lineText.length + 1,
        replaceText: '',
      };
    }
    return {
      kind: 'continue',
      insertText: `\n${indent}${bullet} `,
    };
  }

  const quoteMatch = BLOCKQUOTE_RE.exec(lineText);
  if (quoteMatch) {
    const rawPrefix = quoteMatch[1] ?? '> ';
    const content = quoteMatch[2] ?? '';
    if (cursorColumn - 1 < rawPrefix.length) return null;
    if (content.trim().length === 0) {
      return {
        kind: 'exit',
        replaceStartColumn: 1,
        replaceEndColumn: lineText.length + 1,
        replaceText: '',
      };
    }
    const normalizedPrefix = rawPrefix.endsWith(' ') ? rawPrefix : `${rawPrefix} `;
    return {
      kind: 'continue',
      insertText: `\n${normalizedPrefix}`,
    };
  }

  return null;
}

export function computeMarkdownListIndent(
  lineText: string,
  _cursorColumn: number,
  direction: 'indent' | 'outdent',
  indentUnit = '  ',
): MarkdownIndentResult | null {
  const match = ANY_LIST_ITEM_RE.exec(lineText);
  if (!match) return null;
  const leading = match[1] ?? '';

  if (direction === 'indent') {
    return {
      replaceStartColumn: 1,
      replaceEndColumn: 1,
      replaceText: indentUnit,
      columnDelta: indentUnit.length,
    };
  }

  if (leading.length === 0) return null;
  const removeCount = leading.startsWith('\t') ? 1 : Math.min(indentUnit.length, leading.length);
  return {
    replaceStartColumn: 1,
    replaceEndColumn: removeCount + 1,
    replaceText: '',
    columnDelta: -removeCount,
  };
}
