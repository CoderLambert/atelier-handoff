/**
 * @file 补齐 TypeScript 语言服务（特别是 TS7 native preview）缺失的常用 VS Code Quick Fix。
 * @implementation 当 TS LSP 的 `quickfix` 查询未返回对应修复时，复用服务器自身 `source.removeUnusedImports.ts` / `source.organizeImports.ts` 编辑并补充未用符号加下划线、拼写纠正与 TS 诊断抑制注释动作；按标题去重避免与原生动作重复。
 * @updated 2026-12-21T11:10:00-08:00
 */
import type { LspCodeAction, LspDiagnostic } from '#shared/lsp/index.js';

const UNUSED_DIAGNOSTIC_CODES = new Set<string>(['6133', '6192', '6196', '6198', '6199']);
const SPELLING_DIAGNOSTIC_CODES = new Set<string>(['2551', '2552', '2569', '2820']);
const DID_YOU_MEAN_RE = /Did you mean '([^']+)'\?/u;
const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/u;
const IMPORT_LINE_RE = /^\s*import\b/u;
const IMPORT_FROM_RE = /\bfrom\s+['"`]/u;
const TS_EXPECT_ERROR_DIRECTIVE = '@ts-' + 'expect-error';
const TS_IGNORE_DIRECTIVE = '@ts-' + 'ignore';

export interface BuildTsQuickFixesInput {
  readonly serverId: string;
  readonly relativePath: string;
  readonly documentText: string;
  readonly diagnostics: readonly LspDiagnostic[];
  readonly existingActions: readonly LspCodeAction[];
  readonly serverSourceActions?: readonly LspCodeAction[];
}

function diagnosticCodeString(diag: LspDiagnostic): string | null {
  if (diag.code === undefined || diag.code === null) return null;
  return String(diag.code).trim();
}

function isTypeScriptDiagnostic(diag: LspDiagnostic): boolean {
  const src = diag.source?.toLowerCase();
  if (!src) return true;
  return src === 'ts' || src === 'typescript';
}

function getLineText(lines: readonly string[], oneBasedLine: number): string {
  return lines[oneBasedLine - 1] ?? '';
}

function sliceRangeText(
  lines: readonly string[],
  line: number,
  column: number,
  endLine: number,
  endColumn: number,
): string | null {
  if (line !== endLine) return null;
  const text = getLineText(lines, line);
  const start = Math.max(0, column - 1);
  const end = Math.max(start, endColumn - 1);
  if (end <= start || end > text.length) return null;
  return text.slice(start, end);
}

/**
 * Checks whether a 1-based line lies inside a single-line or multi-line `import ...` statement
 * by scanning at most 30 lines upward for `import` without hitting a semicolon/statement boundary.
 */
const NON_IMPORT_STATEMENT_RE =
  /^(?:export|const|let|var|function|async\s+function|class|abstract\s+class|interface|type|enum|return|if|for|while|switch|try|catch|finally|throw|namespace|declare)\b/u;

function isLineInsideImportStatement(lines: readonly string[], oneBasedLine: number): boolean {
  const current = getLineText(lines, oneBasedLine);
  if (IMPORT_LINE_RE.test(current)) return true;
  if (NON_IMPORT_STATEMENT_RE.test(current.trim())) return false;

  const minLine = Math.max(1, oneBasedLine - 30);
  for (let ln = oneBasedLine - 1; ln >= minLine; ln -= 1) {
    const trimmed = getLineText(lines, ln).trim();
    if (!trimmed) continue;
    // A previous single-line or closing `... from '...'` line means the import already ended above us.
    if (IMPORT_FROM_RE.test(trimmed)) return false;
    if (IMPORT_LINE_RE.test(trimmed)) return true;
    if (trimmed.endsWith(';') || trimmed.endsWith('}') || NON_IMPORT_STATEMENT_RE.test(trimmed)) {
      return false;
    }
  }
  return IMPORT_FROM_RE.test(current);
}

export function hasUnusedImportDiagnostic(
  documentText: string,
  diagnostics: readonly LspDiagnostic[],
): boolean {
  const lines = documentText.split('\n');
  return diagnostics.some((diag) => {
    if (!isTypeScriptDiagnostic(diag)) return false;
    const code = diagnosticCodeString(diag);
    if (!code || !UNUSED_DIAGNOSTIC_CODES.has(code)) return false;
    return isLineInsideImportStatement(lines, diag.line);
  });
}

export function buildSupplementalTsQuickFixes(input: BuildTsQuickFixesInput): LspCodeAction[] {
  const {
    serverId,
    relativePath,
    documentText,
    diagnostics,
    existingActions,
    serverSourceActions,
  } = input;
  if (diagnostics.length === 0) return [];

  const tsDiagnostics = diagnostics.filter(isTypeScriptDiagnostic);
  if (tsDiagnostics.length === 0) return [];

  const seenTitles = new Set<string>(existingActions.map((a) => a.title.trim().toLowerCase()));
  const result: LspCodeAction[] = [];

  const pushUnique = (action: LspCodeAction) => {
    const key = action.title.trim().toLowerCase();
    if (!key || seenTitles.has(key)) return;
    seenTitles.add(key);
    result.push(action);
  };

  const lines = documentText.split('\n');
  let hasUnusedImport = false;

  for (const diag of tsDiagnostics) {
    const code = diagnosticCodeString(diag);
    if (!code) continue;

    // 1. Spelling fix: ts(2551) / ts(2552) / ts(2569) / ts(2820) — "Did you mean 'X'?"
    if (SPELLING_DIAGNOSTIC_CODES.has(code)) {
      const match = DID_YOU_MEAN_RE.exec(diag.message);
      const suggestion = match?.[1]?.trim();
      if (suggestion && diag.line === diag.endLine && diag.endColumn > diag.column) {
        pushUnique({
          title: `Change spelling to '${suggestion}'`,
          kind: 'quickfix',
          isPreferred: true,
          serverId,
          edit: {
            changes: [
              {
                path: relativePath,
                edits: [
                  {
                    range: {
                      line: diag.line,
                      column: diag.column,
                      endLine: diag.endLine,
                      endColumn: diag.endColumn,
                    },
                    newText: suggestion,
                  },
                ],
              },
            ],
          },
        });
      }
      continue;
    }

    // 2. Unused symbol: ts(6133) / ts(6192) / ts(6196) / ts(6198) / ts(6199)
    if (UNUSED_DIAGNOSTIC_CODES.has(code)) {
      if (isLineInsideImportStatement(lines, diag.line)) {
        hasUnusedImport = true;
      } else {
        const ident = sliceRangeText(lines, diag.line, diag.column, diag.endLine, diag.endColumn);
        if (ident && IDENTIFIER_RE.test(ident) && !ident.startsWith('_')) {
          pushUnique({
            title: `Prefix '${ident}' with '_'`,
            kind: 'quickfix',
            isPreferred: existingActions.length === 0,
            serverId,
            edit: {
              changes: [
                {
                  path: relativePath,
                  edits: [
                    {
                      range: {
                        line: diag.line,
                        column: diag.column,
                        endLine: diag.line,
                        endColumn: diag.column,
                      },
                      newText: '_',
                    },
                  ],
                },
              ],
            },
          });
        }
      }
    }
  }

  // Surface TypeScript server's own remove-unused-imports / organize-imports actions as quickfix
  // when the cursor is on an unused import diagnostic (matches VS Code's unused-import lightbulb).
  if (hasUnusedImport && serverSourceActions && serverSourceActions.length > 0) {
    const removeUnused = serverSourceActions.find(
      (a) =>
        a.kind?.startsWith('source.removeUnusedImports') ||
        a.title.toLowerCase().includes('remove unused'),
    );
    if (removeUnused?.edit) {
      pushUnique({
        title: removeUnused.title,
        kind: 'quickfix',
        isPreferred: existingActions.length === 0,
        edit: removeUnused.edit,
        serverId,
      });
    }
    const organize = serverSourceActions.find(
      (a) =>
        a.kind?.startsWith('source.organizeImports') ||
        a.title.toLowerCase().includes('organize imports'),
    );
    if (organize?.edit) {
      pushUnique({
        title: organize.title,
        kind: 'quickfix',
        isPreferred: false,
        edit: organize.edit,
        serverId,
      });
    }
  }

  // 3. Universal TS diagnostic suppression quickfix for any TS diagnostic on the line.
  const primaryDiag = tsDiagnostics[0];
  if (primaryDiag) {
    const prevLine = primaryDiag.line > 1 ? getLineText(lines, primaryDiag.line - 1) : '';
    if (!prevLine.includes(TS_EXPECT_ERROR_DIRECTIVE) && !prevLine.includes(TS_IGNORE_DIRECTIVE)) {
      const diagLineText = getLineText(lines, primaryDiag.line);
      const indentMatch = /^([ \t]*)/u.exec(diagLineText);
      const indent = indentMatch?.[1] ?? '';
      pushUnique({
        title: `Ignore with ${TS_EXPECT_ERROR_DIRECTIVE}`,
        kind: 'quickfix',
        isPreferred: false,
        serverId,
        edit: {
          changes: [
            {
              path: relativePath,
              edits: [
                {
                  range: {
                    line: primaryDiag.line,
                    column: 1,
                    endLine: primaryDiag.line,
                    endColumn: 1,
                  },
                  newText: `${indent}// ${TS_EXPECT_ERROR_DIRECTIVE}\n`,
                },
              ],
            },
          ],
        },
      });
    }
  }

  return result;
}
