/**
 * @file 基于成熟 diff 库（jsdiff）计算 Monaco 最小行级编辑操作，避免外部同步全量覆写破坏光标、滚动位置与撤销栈。
 * @implementation 使用 diff@9 的 Myers diffLines 生成非重叠 1-based 行区间编辑集，对超大文件自动回退单次全量替换以保证主线程流畅。
 * @updated 2026-12-21T08:22:00-08:00
 */
import { diffLines } from 'diff';

export interface MinimalLineEdit {
  readonly startLineNumber: number;
  readonly startColumn: number;
  readonly endLineNumber: number;
  readonly endColumn: number;
  readonly text: string;
}

const MAX_MINIMAL_DIFF_CHARS = 400_000;

function splitLinesPreserveCount(text: string): readonly string[] {
  return text.split(/\r\n|\n/u);
}

function buildFullModelEdit(previousText: string, nextText: string): readonly MinimalLineEdit[] {
  const prevLines = splitLinesPreserveCount(previousText);
  const lastLine = Math.max(1, prevLines.length);
  const lastCol = (prevLines[lastLine - 1]?.length ?? 0) + 1;
  return [
    {
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: lastLine,
      endColumn: lastCol,
      text: nextText,
    },
  ];
}

/**
 * 将 `previousText` -> `nextText` 转换为一组按 `previousText` 1-based 坐标定位的非重叠编辑，
 * 供 Monaco `model.pushEditOperations` 原子执行。
 */
export function computeMinimalLineEdits(
  previousText: string,
  nextText: string,
): readonly MinimalLineEdit[] {
  if (previousText === nextText) return [];
  if (previousText.length + nextText.length > MAX_MINIMAL_DIFF_CHARS) {
    return buildFullModelEdit(previousText, nextText);
  }
  if (previousText.length === 0) {
    return [
      {
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 1,
        text: nextText,
      },
    ];
  }

  const prevLines = splitLinesPreserveCount(previousText);
  const totalPrevLines = prevLines.length;
  const lineEndCol = (lineNumber: number): number =>
    (prevLines[Math.min(Math.max(1, lineNumber), totalPrevLines) - 1]?.length ?? 0) + 1;

  const chunks = diffLines(previousText, nextText);
  const edits: MinimalLineEdit[] = [];

  // Track exact 1-based (line, col) cursor in `previousText` as we walk unchanged/removed chunks.
  let curLine = 1;
  let curCol = 1;

  const advanceCursor = (segment: string): { line: number; col: number } => {
    let line = curLine;
    let col = curCol;
    for (let i = 0; i < segment.length; i += 1) {
      const ch = segment[i];
      if (ch === '\r') {
        if (segment[i + 1] === '\n') i += 1;
        line += 1;
        col = 1;
      } else if (ch === '\n') {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
    }
    return { line, col };
  };

  let idx = 0;
  while (idx < chunks.length) {
    const chunk = chunks[idx];
    if (!chunk) {
      idx += 1;
      continue;
    }

    if (!chunk.added && !chunk.removed) {
      const nextPos = advanceCursor(chunk.value);
      curLine = nextPos.line;
      curCol = nextPos.col;
      idx += 1;
      continue;
    }

    // Coalesce contiguous removed + added chunks into a single atomic hunk replacement.
    const startLine = curLine;
    const startCol = curCol;
    let inserted = '';
    while (idx < chunks.length) {
      const part = chunks[idx];
      if (!part || (!part.added && !part.removed)) break;
      if (part.removed) {
        const nextPos = advanceCursor(part.value);
        curLine = nextPos.line;
        curCol = nextPos.col;
      } else if (part.added) {
        inserted += part.value;
      }
      idx += 1;
    }

    const clampedEndLine = Math.min(curLine, totalPrevLines);
    const clampedEndCol = Math.min(curCol, lineEndCol(clampedEndLine));
    edits.push({
      startLineNumber: Math.min(startLine, totalPrevLines),
      startColumn: Math.min(startCol, lineEndCol(startLine)),
      endLineNumber: clampedEndLine,
      endColumn: clampedEndCol,
      text: inserted,
    });
  }

  return edits;
}

/**
 * 纯内存验证辅助：按倒序将 `MinimalLineEdit[]` 应用到 `previousText`，用于单元测试验证等价性。
 */
export function applyMinimalLineEditsForTest(
  previousText: string,
  edits: readonly MinimalLineEdit[],
): string {
  if (edits.length === 0) return previousText;
  const lineStarts: number[] = [0];
  for (let i = 0; i < previousText.length; i += 1) {
    if (previousText[i] === '\r') {
      if (previousText[i + 1] === '\n') i += 1;
      lineStarts.push(i + 1);
    } else if (previousText[i] === '\n') {
      lineStarts.push(i + 1);
    }
  }
  const toOffset = (line: number, col: number): number => {
    const base = lineStarts[Math.max(0, Math.min(line - 1, lineStarts.length - 1))] ?? 0;
    return Math.min(previousText.length, base + Math.max(0, col - 1));
  };

  let result = previousText;
  const sorted = [...edits].sort((a, b) =>
    a.startLineNumber !== b.startLineNumber
      ? b.startLineNumber - a.startLineNumber
      : b.startColumn - a.startColumn,
  );
  for (const edit of sorted) {
    const start = toOffset(edit.startLineNumber, edit.startColumn);
    const end = toOffset(edit.endLineNumber, edit.endColumn);
    result = result.slice(0, start) + edit.text + result.slice(end);
  }
  return result;
}
