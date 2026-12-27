/**
 * @file 基于 diff 包计算写前后变更行区间，并按增量区间过滤 AST error 命中项。
 * @implementation 复用成熟库 diff 的 Myers diffLines 算法（忽略 CRLF 差异与尾部换行扰动），确保旧行老债、纯删除与重复片段不产生误报。
 * @updated 2026-12-27T09:29:00-08:00
 */
import { diffLines } from 'diff';
import type { AstScanMatch } from '#shared/ast-rules/types.js';

export interface ChangedLineSpan {
  readonly startLine: number;
  readonly endLine: number;
}

function normalizeTrailingNewline(text: string): string {
  if (!text) return '';
  return text.endsWith('\n') ? text : `${text}\n`;
}

function countPartLines(value: string): number {
  if (!value) return 0;
  const trimmed = value.endsWith('\r\n')
    ? value.slice(0, -2)
    : value.endsWith('\n')
      ? value.slice(0, -1)
      : value;
  if (!trimmed) return 1;
  return trimmed.split(/\r?\n/u).length;
}

function appendSpan(spans: ChangedLineSpan[], startLine: number, endLine: number): void {
  const previous = spans.at(-1);
  if (previous && previous.endLine + 1 >= startLine) {
    spans[spans.length - 1] = {
      startLine: previous.startLine,
      endLine: Math.max(previous.endLine, endLine),
    };
    return;
  }
  spans.push({ startLine, endLine });
}

export function computeChangedLineSpans(
  beforeText: string | undefined,
  afterText: string,
): ChangedLineSpan[] {
  if (!afterText) return [];
  const parts = diffLines(
    normalizeTrailingNewline(beforeText ?? ''),
    normalizeTrailingNewline(afterText),
    { stripTrailingCr: true },
  );
  const spans: ChangedLineSpan[] = [];
  let currentAfterLine = 1;

  for (const part of parts) {
    const lineCount = part.count ?? countPartLines(part.value);
    if (part.removed) {
      continue;
    }
    if (part.added && lineCount > 0) {
      appendSpan(spans, currentAfterLine, currentAfterLine + lineCount - 1);
    }
    currentAfterLine += lineCount;
  }

  return spans;
}

export function filterMatchesByChangedSpans(
  matches: readonly AstScanMatch[],
  changedSpans: readonly ChangedLineSpan[],
): AstScanMatch[] {
  if (changedSpans.length === 0) return [];
  return matches.filter(
    (match) =>
      match.diagnostic.severity === 'error' &&
      changedSpans.some(
        (span) =>
          match.diagnostic.line <= span.endLine && match.diagnostic.endLine >= span.startLine,
      ),
  );
}
