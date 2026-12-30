/**
 * @file 提供浏览器安全的 Git 合并冲突标记解析与块级解决纯函数。
 * @implementation 解析标准 2-way 与 diff3 3-way 冲突标记输出结构化行号与文本，并按块替换且保留原有行尾格式。
 * @updated 2026-12-29T20:26:00-06:00
 */

export type GitConflictResolutionChoice = 'current' | 'incoming' | 'both';

export interface GitConflictBlock {
  index: number;
  startLine: number;
  baseLine?: number;
  separatorLine: number;
  endLine: number;
  currentLabel: string;
  incomingLabel: string;
  currentText: string;
  baseText?: string;
  incomingText: string;
}

export interface GitConflictDocument {
  blocks: GitConflictBlock[];
  hasConflicts: boolean;
}

interface SourceLine {
  text: string;
  eol: '\r\n' | '\n' | '';
}

const START_MARKER = /^<{7}(?: (.*))?$/u;
const BASE_MARKER = /^\|{7}(?: (.*))?$/u;
const SEPARATOR_MARKER = /^={7}$/u;
const END_MARKER = /^>{7}(?: (.*))?$/u;

function splitSourceLines(content: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let offset = 0;
  while (offset < content.length) {
    const lf = content.indexOf('\n', offset);
    if (lf === -1) {
      lines.push({ text: content.slice(offset), eol: '' });
      break;
    }
    if (lf > offset && content.charCodeAt(lf - 1) === 13) {
      lines.push({ text: content.slice(offset, lf - 1), eol: '\r\n' });
    } else {
      lines.push({ text: content.slice(offset, lf), eol: '\n' });
    }
    offset = lf + 1;
  }
  return lines;
}

function joinSectionText(lines: readonly SourceLine[]): string {
  if (lines.length === 0) return '';
  let out = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    out += i < lines.length - 1 ? line.text + line.eol : line.text;
  }
  return out;
}

function serializeLines(lines: readonly SourceLine[]): string {
  let out = '';
  for (const line of lines) out += line.text + line.eol;
  return out;
}

/**
 * 解析文本中的 Git 冲突块（支持 2-way 与 diff3 3-way）。
 * 行号全部采用 1-based 编号，与 Monaco 编辑器坐标一致。
 */
export function parseConflictDocument(content: string): GitConflictDocument {
  const lines = splitSourceLines(content);
  const blocks: GitConflictBlock[] = [];

  let state: 'idle' | 'current' | 'base' | 'incoming' = 'idle';
  let startIdx = -1;
  let baseIdx = -1;
  let sepIdx = -1;
  let currentLabel = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const text = line.text;
    const startMatch = state === 'idle' ? START_MARKER.exec(text) : null;
    if (startMatch) {
      state = 'current';
      startIdx = i;
      baseIdx = -1;
      sepIdx = -1;
      currentLabel = (startMatch[1] ?? '').trim();
      continue;
    }

    if (state === 'current') {
      if (BASE_MARKER.test(text)) {
        state = 'base';
        baseIdx = i;
        continue;
      }
      if (SEPARATOR_MARKER.test(text)) {
        state = 'incoming';
        sepIdx = i;
        continue;
      }
    } else if (state === 'base') {
      if (SEPARATOR_MARKER.test(text)) {
        state = 'incoming';
        sepIdx = i;
        continue;
      }
    } else if (state === 'incoming') {
      const endMatch = END_MARKER.exec(text);
      if (endMatch) {
        const currentEnd = baseIdx !== -1 ? baseIdx : sepIdx;
        const block: GitConflictBlock = {
          index: blocks.length,
          startLine: startIdx + 1,
          separatorLine: sepIdx + 1,
          endLine: i + 1,
          currentLabel,
          incomingLabel: (endMatch[1] ?? '').trim(),
          currentText: joinSectionText(lines.slice(startIdx + 1, currentEnd)),
          incomingText: joinSectionText(lines.slice(sepIdx + 1, i)),
        };
        if (baseIdx !== -1) {
          block.baseLine = baseIdx + 1;
          block.baseText = joinSectionText(lines.slice(baseIdx + 1, sepIdx));
        }
        blocks.push(block);
        state = 'idle';
        startIdx = -1;
        baseIdx = -1;
        sepIdx = -1;
        currentLabel = '';
      }
    }
  }

  return { blocks, hasConflicts: blocks.length > 0 };
}

/**
 * 将指定索引的冲突块替换为 current / incoming / both，保留原有行尾与周边未改动内容。
 */
export function resolveConflictBlock(
  content: string,
  blockIndex: number,
  choice: GitConflictResolutionChoice,
): string {
  const { blocks } = parseConflictDocument(content);
  const block = blocks[blockIndex];
  if (!block || blockIndex < 0) return content;

  const lines = splitSourceLines(content);
  const startIdx = block.startLine - 1;
  const currentEnd = (block.baseLine ?? block.separatorLine) - 1;
  const sepIdx = block.separatorLine - 1;
  const endIdx = block.endLine - 1;

  const currentLines = lines.slice(startIdx + 1, currentEnd);
  const incomingLines = lines.slice(sepIdx + 1, endIdx);
  const chosenLines =
    choice === 'current'
      ? currentLines
      : choice === 'incoming'
        ? incomingLines
        : [...currentLines, ...incomingLines];

  const closingEol = lines[endIdx]?.eol ?? '';
  const replacementLines =
    closingEol === '' && chosenLines.length > 0
      ? chosenLines.map((line, idx) =>
          idx === chosenLines.length - 1 ? { text: line.text, eol: '' as const } : line,
        )
      : chosenLines;

  return (
    serializeLines(lines.slice(0, startIdx)) +
    serializeLines(replacementLines) +
    serializeLines(lines.slice(endIdx + 1))
  );
}
