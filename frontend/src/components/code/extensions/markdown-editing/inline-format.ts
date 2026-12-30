/**
 * @file 提供 Markdown 行内格式包裹/剥离、插入链接与任务列表复选框切换纯函数。
 * @implementation 支持 **、*、`、~~ 的选区包裹、内外标记反向剥离与空选区居中插入，Ctrl/Cmd+K 插入链接模板，以及任务列表 - [ ] / - [x] 状态切换。
 * @updated 2026-12-30T08:16:00-08:00
 */

export type MarkdownInlineMarker = '**' | '*' | '`' | '~~';

export interface MarkdownInlineFormatInput {
  readonly lineText: string;
  readonly startColumn: number;
  readonly endColumn: number;
  readonly marker: MarkdownInlineMarker;
}

export interface MarkdownInlineFormatResult {
  readonly replaceStartColumn: number;
  readonly replaceEndColumn: number;
  readonly replaceText: string;
  readonly nextStartColumn: number;
  readonly nextEndColumn: number;
}

export function computeMarkdownInlineFormat(
  input: MarkdownInlineFormatInput,
): MarkdownInlineFormatResult {
  const { lineText, startColumn, endColumn, marker } = input;
  const markerLen = marker.length;
  const startIdx = Math.max(0, startColumn - 1);
  const endIdx = Math.max(startIdx, endColumn - 1);
  const selected = lineText.slice(startIdx, endIdx);

  if (selected.length === 0) {
    return {
      replaceStartColumn: startColumn,
      replaceEndColumn: endColumn,
      replaceText: `${marker}${marker}`,
      nextStartColumn: startColumn + markerLen,
      nextEndColumn: startColumn + markerLen,
    };
  }

  // Case 1: Selected text itself starts and ends with marker (e.g., selected `code`).
  if (
    selected.length >= markerLen * 2 &&
    selected.startsWith(marker) &&
    selected.endsWith(marker)
  ) {
    const inner = selected.slice(markerLen, selected.length - markerLen);
    return {
      replaceStartColumn: startColumn,
      replaceEndColumn: endColumn,
      replaceText: inner,
      nextStartColumn: startColumn,
      nextEndColumn: startColumn + inner.length,
    };
  }

  // Case 2: Surrounding characters immediately outside selection are the marker (e.g., **|world|**).
  const beforeStart = startIdx - markerLen;
  const afterEnd = endIdx + markerLen;
  if (
    beforeStart >= 0 &&
    afterEnd <= lineText.length &&
    lineText.slice(beforeStart, startIdx) === marker &&
    lineText.slice(endIdx, afterEnd) === marker
  ) {
    return {
      replaceStartColumn: beforeStart + 1,
      replaceEndColumn: afterEnd + 1,
      replaceText: selected,
      nextStartColumn: beforeStart + 1,
      nextEndColumn: beforeStart + 1 + selected.length,
    };
  }

  // Case 3: Wrap selected text with marker.
  return {
    replaceStartColumn: startColumn,
    replaceEndColumn: endColumn,
    replaceText: `${marker}${selected}${marker}`,
    nextStartColumn: startColumn + markerLen,
    nextEndColumn: endColumn + markerLen,
  };
}

const HTTP_URL_PREFIX_RE = /^https?:\/\/\S+$/iu;

export function computeInsertLinkEdit(
  lineText: string,
  startColumn: number,
  endColumn: number,
): MarkdownInlineFormatResult {
  const startIdx = Math.max(0, startColumn - 1);
  const endIdx = Math.max(startIdx, endColumn - 1);
  const selected = lineText.slice(startIdx, endIdx);

  if (selected.length === 0) {
    return {
      replaceStartColumn: startColumn,
      replaceEndColumn: endColumn,
      replaceText: '[](url)',
      nextStartColumn: startColumn + 1,
      nextEndColumn: startColumn + 1,
    };
  }

  if (HTTP_URL_PREFIX_RE.test(selected.trim())) {
    const trimmed = selected.trim();
    return {
      replaceStartColumn: startColumn,
      replaceEndColumn: endColumn,
      replaceText: `[](${trimmed})`,
      nextStartColumn: startColumn + 1,
      nextEndColumn: startColumn + 1,
    };
  }

  const wrapped = `[${selected}](url)`;
  const urlStart = startColumn + 1 + selected.length + 2;
  return {
    replaceStartColumn: startColumn,
    replaceEndColumn: endColumn,
    replaceText: wrapped,
    nextStartColumn: urlStart,
    nextEndColumn: urlStart + 3,
  };
}

const TASK_CHECKBOX_RE = /^(\s*[-*+]\s+)\[([ xX])\](\s*.*)$/u;
const PLAIN_BULLET_RE = /^(\s*[-*+]\s+)(.*)$/u;
const LEADING_WS_RE = /^(\s*)(.*)$/u;

export function computeTaskListToggle(lineText: string): string {
  const taskMatch = TASK_CHECKBOX_RE.exec(lineText);
  if (taskMatch) {
    const prefix = taskMatch[1] ?? '- ';
    const state = taskMatch[2] ?? ' ';
    const rest = taskMatch[3] ?? '';
    const nextState = state === ' ' ? 'x' : ' ';
    return `${prefix}[${nextState}]${rest}`;
  }

  const bulletMatch = PLAIN_BULLET_RE.exec(lineText);
  if (bulletMatch) {
    const prefix = bulletMatch[1] ?? '- ';
    const rest = bulletMatch[2] ?? '';
    return `${prefix}[ ] ${rest}`;
  }

  const wsMatch = LEADING_WS_RE.exec(lineText);
  const indent = wsMatch?.[1] ?? '';
  const body = wsMatch?.[2] ?? lineText;
  return `${indent}- [ ] ${body}`;
}
