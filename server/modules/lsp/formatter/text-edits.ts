/**
 * @file 代码格式化语言推断与基于 jsdiff 的最小行级 LspTextEdit 计算模块。
 * @implementation 从 formatter.ts 拆出，纯函数无外部 I/O，对超大文档自动退化为全文单次替换编辑。
 * @updated 2026-12-28T10:52:00-08:00
 */
import { extname } from 'node:path';
import { diffLines } from 'diff';
import type { LspTextEdit } from '#shared/lsp/index.js';

const MAX_MINIMAL_DIFF_CHARS = 400_000;

export function inferFormatterLanguage(relativePath: string): string | null {
  const ext = extname(relativePath).toLowerCase();
  switch (ext) {
    case '.ts':
    case '.mts':
    case '.cts':
      return 'typescript';
    case '.tsx':
      return 'typescriptreact';
    case '.js':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    case '.jsx':
      return 'javascriptreact';
    case '.json':
      return 'json';
    case '.jsonc':
      return 'jsonc';
    case '.css':
      return 'css';
    case '.scss':
      return 'scss';
    case '.less':
      return 'less';
    case '.html':
    case '.htm':
      return 'html';
    case '.md':
    case '.mdx':
      return 'markdown';
    case '.yml':
    case '.yaml':
      return 'yaml';
    case '.graphql':
    case '.gql':
      return 'graphql';
    case '.py':
    case '.pyi':
      return 'python';
    case '.go':
      return 'go';
    case '.rs':
      return 'rust';
    case '.toml':
      return 'toml';
    case '.vue':
      return 'vue';
    case '.svelte':
      return 'svelte';
    case '.astro':
      return 'astro';
    case '.sh':
    case '.bash':
    case '.zsh':
      return 'shell';
    default:
      return null;
  }
}

export function computeFullDocumentTextEdit(
  original: string,
  formatted: string,
): readonly LspTextEdit[] {
  if (original === formatted) return [];
  const lines = original.split(/\r\n|\n/u);
  const endLine = Math.max(1, lines.length);
  const lastLine = lines[lines.length - 1] ?? '';
  const endColumn = lastLine.length + 1;
  return [
    {
      range: {
        line: 1,
        column: 1,
        endLine,
        endColumn,
      },
      newText: formatted,
    },
  ];
}

/**
 * 基于成熟 diff 库（jsdiff `diffLines`）计算最小非重叠 1-based 行级 `LspTextEdit[]`，
 * 避免格式化时全量替换破坏编辑器光标、折叠与撤销栈粒度。
 */
export function computeMinimalDocumentTextEdits(
  original: string,
  formatted: string,
): readonly LspTextEdit[] {
  if (original === formatted) return [];
  if (original.length + formatted.length > MAX_MINIMAL_DIFF_CHARS) {
    return computeFullDocumentTextEdit(original, formatted);
  }
  if (original.length === 0) {
    return [
      {
        range: { line: 1, column: 1, endLine: 1, endColumn: 1 },
        newText: formatted,
      },
    ];
  }

  const prevLines = original.split(/\r\n|\n/u);
  const totalPrevLines = prevLines.length;
  const lineEndCol = (lineNumber: number): number =>
    (prevLines[Math.min(Math.max(1, lineNumber), totalPrevLines) - 1]?.length ?? 0) + 1;

  const chunks = diffLines(original, formatted);
  const edits: LspTextEdit[] = [];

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
      range: {
        line: Math.min(startLine, totalPrevLines),
        column: Math.min(startCol, lineEndCol(startLine)),
        endLine: clampedEndLine,
        endColumn: clampedEndCol,
      },
      newText: inserted,
    });
  }

  return edits;
}
