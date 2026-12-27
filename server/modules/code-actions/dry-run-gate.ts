/**
 * @file 提供非重叠逆序 LspTextEdit 应用器与零污染内存 Dry-Run 门禁（AST + 虚拟兄弟 URI TS 复检）。
 * @implementation 先校验区间合法性与非重叠并按 (endLine, endColumn) 逆序打补丁，再通过 ast-grep --stdin 与虚拟兄弟路径 .__atelier_ast_dryrun_<uuid> 验证零残留与零新增 TS 错误。
 * @updated 2026-12-27T10:52:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { dirname, extname } from 'node:path';
import type { AstScanMatch } from '#shared/ast-rules/types.js';
import type { LspDiagnostic, LspRange, LspTextEdit } from '#shared/lsp/index.js';
import { normalizeCanonicalRuleId, scanStdinWithAstGrep } from '#server/modules/ast-rules/index.js';

const TS_LIKE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);

function comparePosition(aLine: number, aCol: number, bLine: number, bCol: number): number {
  if (aLine !== bLine) return aLine - bLine;
  return aCol - bCol;
}

function validateRangeOrder(range: LspRange): void {
  if (
    range.line < 1 ||
    range.column < 1 ||
    range.endLine < 1 ||
    range.endColumn < 1 ||
    comparePosition(range.line, range.column, range.endLine, range.endColumn) > 0
  ) {
    throw new Error(
      `Invalid edit range (${range.line}:${range.column}-${range.endLine}:${range.endColumn})`,
    );
  }
}

function buildLineStarts(content: string): number[] {
  const starts: number[] = [0];
  for (let i = 0; i < content.length; i += 1) {
    if (content.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function positionToOffset(
  content: string,
  lineStarts: readonly number[],
  line: number,
  column: number,
): number {
  const lineIndex = line - 1;
  if (lineIndex < 0 || lineIndex >= lineStarts.length) {
    throw new Error(`Edit line ${line} is out of bounds (1..${lineStarts.length}).`);
  }
  const lineStart = lineStarts[lineIndex] ?? 0;
  const nextLineStart = lineStarts[lineIndex + 1];
  let lineEnd = nextLineStart !== undefined ? nextLineStart - 1 : content.length;
  if (lineEnd > lineStart && content.charCodeAt(lineEnd - 1) === 13) {
    lineEnd -= 1;
  }
  const maxColumn = lineEnd - lineStart + 1;
  if (column < 1 || column > maxColumn) {
    throw new Error(`Edit column ${column} at line ${line} is out of bounds (1..${maxColumn}).`);
  }
  return lineStart + (column - 1);
}

export function applyNonOverlappingTextEdits(
  content: string,
  edits: readonly LspTextEdit[],
): string {
  if (edits.length === 0) return content;

  const lineStarts = buildLineStarts(content);
  const resolved = edits.map((edit) => {
    validateRangeOrder(edit.range);
    const startOffset = positionToOffset(content, lineStarts, edit.range.line, edit.range.column);
    const endOffset = positionToOffset(
      content,
      lineStarts,
      edit.range.endLine,
      edit.range.endColumn,
    );
    return { edit, startOffset, endOffset };
  });

  const ascending = [...resolved].sort((a, b) =>
    a.startOffset !== b.startOffset ? a.startOffset - b.startOffset : a.endOffset - b.endOffset,
  );
  for (let i = 1; i < ascending.length; i += 1) {
    const prev = ascending[i - 1];
    const curr = ascending[i];
    if (!prev || !curr) continue;
    const overlaps =
      curr.startOffset < prev.endOffset ||
      (prev.startOffset === prev.endOffset &&
        curr.startOffset === curr.endOffset &&
        prev.startOffset === curr.startOffset);
    if (overlaps) {
      throw new Error('Overlapping LspTextEdit ranges are not allowed.');
    }
  }

  const descending = [...resolved].sort((a, b) => {
    const endCmp = comparePosition(
      b.edit.range.endLine,
      b.edit.range.endColumn,
      a.edit.range.endLine,
      a.edit.range.endColumn,
    );
    if (endCmp !== 0) return endCmp;
    return comparePosition(
      b.edit.range.line,
      b.edit.range.column,
      a.edit.range.line,
      a.edit.range.column,
    );
  });

  let next = content;
  for (const item of descending) {
    next = next.slice(0, item.startOffset) + item.edit.newText + next.slice(item.endOffset);
  }
  return next;
}

export function buildVirtualDryRunSiblingPath(filePath: string): string {
  const normalized = filePath.replace(/\\/gu, '/');
  const dir = dirname(normalized);
  const ext = extname(normalized) || '.ts';
  const virtualName = `.__atelier_ast_dryrun_${randomUUID().replaceAll('-', '').slice(0, 12)}${ext}`;
  return dir === '.' || dir === '' ? virtualName : `${dir}/${virtualName}`;
}

export interface VirtualTsCheckParams {
  readonly projectId: string;
  readonly filePath: string;
  readonly virtualPath: string;
  readonly originalContent: string;
  readonly candidateContent: string;
  readonly signal?: AbortSignal;
}

export interface DryRunGateParams {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly filePath: string;
  readonly originalContent: string;
  readonly candidateContent: string;
  readonly diagnostic: LspDiagnostic;
  readonly signal?: AbortSignal;
  readonly scanAst?: (params: {
    readonly projectRoot: string;
    readonly filePath: string;
    readonly content: string;
    readonly signal?: AbortSignal;
  }) => Promise<readonly AstScanMatch[]>;
  readonly checkVirtualTsErrors?: (params: VirtualTsCheckParams) => Promise<readonly string[]>;
}

export interface DryRunGateResult {
  readonly ok: boolean;
  readonly astRemaining: number;
  readonly newTsErrors: number;
  readonly errors: readonly string[];
  readonly virtualPath?: string;
}

export async function runAstFixDryRunGate(params: DryRunGateParams): Promise<DryRunGateResult> {
  const {
    projectId,
    projectRoot,
    filePath,
    originalContent,
    candidateContent,
    diagnostic,
    signal,
    scanAst,
    checkVirtualTsErrors,
  } = params;

  const runScan =
    scanAst ??
    (async (input: {
      readonly projectRoot: string;
      readonly filePath: string;
      readonly content: string;
      readonly signal?: AbortSignal;
    }) =>
      scanStdinWithAstGrep({
        projectRoot: input.projectRoot,
        filePath: input.filePath,
        content: input.content,
        ...(input.signal ? { signal: input.signal } : {}),
      }));

  const targetCode = diagnostic.code !== undefined ? String(diagnostic.code) : null;
  const targetCanonical = targetCode ? normalizeCanonicalRuleId(targetCode) : null;

  const [beforeMatches, afterMatches] = await Promise.all([
    runScan({ projectRoot, filePath, content: originalContent, signal }),
    runScan({ projectRoot, filePath, content: candidateContent, signal }),
  ]);

  const errors: string[] = [];
  const targetRemaining = afterMatches.filter(
    (m) =>
      targetCode !== null &&
      (m.ruleId === targetCode ||
        (targetCanonical !== null && m.canonicalRuleId === targetCanonical)),
  );
  if (targetRemaining.length > 0) {
    errors.push(
      `AST violation "${targetCode}" still present (${targetRemaining.length} occurrence(s)).`,
    );
  }

  const beforeErrorCounts = new Map<string, number>();
  for (const m of beforeMatches) {
    if (m.diagnostic.severity !== 'error') continue;
    beforeErrorCounts.set(m.canonicalRuleId, (beforeErrorCounts.get(m.canonicalRuleId) ?? 0) + 1);
  }
  const afterErrorCounts = new Map<string, number>();
  for (const m of afterMatches) {
    if (m.diagnostic.severity !== 'error') continue;
    afterErrorCounts.set(m.canonicalRuleId, (afterErrorCounts.get(m.canonicalRuleId) ?? 0) + 1);
  }
  let introducedAstErrors = 0;
  for (const [ruleId, count] of afterErrorCounts) {
    const prevCount = beforeErrorCounts.get(ruleId) ?? 0;
    if (count > prevCount) {
      introducedAstErrors += count - prevCount;
      errors.push(`Introduced new AST error "${ruleId}" (+${count - prevCount}).`);
    }
  }

  let virtualPath: string | undefined;
  let newTsErrors = 0;
  const ext = extname(filePath).toLowerCase();
  if (TS_LIKE_EXTENSIONS.has(ext) && checkVirtualTsErrors) {
    virtualPath = buildVirtualDryRunSiblingPath(filePath);
    const tsErrors = await checkVirtualTsErrors({
      projectId,
      filePath,
      virtualPath,
      originalContent,
      candidateContent,
      signal,
    });
    newTsErrors = tsErrors.length;
    for (const msg of tsErrors.slice(0, 8)) {
      errors.push(msg);
    }
  }

  const astRemaining = targetRemaining.length + introducedAstErrors;
  return {
    ok: astRemaining === 0 && newTsErrors === 0,
    astRemaining,
    newTsErrors,
    errors: errors.slice(0, 10),
    ...(virtualPath ? { virtualPath } : {}),
  };
}
