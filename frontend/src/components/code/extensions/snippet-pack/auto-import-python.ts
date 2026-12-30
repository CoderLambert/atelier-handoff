/**
 * @file Python 代码片段自动导入解析与合并引擎。
 * @implementation 跳过 shebang、编码注释、模块 docstring 与 `from __future__ import`，支持 `from mod import a, b` 去重合并与 `import mod` 声明。
 * @updated 2026-12-30T05:32:00-08:00
 */
import type { SnippetImportSpec } from '@shared/editor-extensions';
import {
  detectEol,
  parseNamedSpecItem,
  splitLines,
  type AutoImportMissingSummary,
  type AutoImportPlan,
  type AutoImportTextEdit,
  type ParsedPyImport,
} from './auto-import-shared';

function findPythonHeaderEndLine(lines: readonly string[]): number {
  let i = 0;
  if (lines[0]?.startsWith('#!')) i = 1;
  if (i < lines.length && /^#.*coding[:=]\s*[-\w.]+/u.test(lines[i] ?? '')) i++;

  while (i < lines.length) {
    const trimmed = (lines[i] ?? '').trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      i++;
      continue;
    }
    // Module docstring
    const docMatch = /^[rRuUfFbB]{0,2}("""|''')/u.exec(trimmed);
    if (docMatch?.[1]) {
      const delim = docMatch[1];
      const afterOpen = trimmed.slice(docMatch[0].length);
      if (afterOpen.includes(delim)) {
        i++;
        continue;
      }
      i++;
      while (i < lines.length && !(lines[i] ?? '').includes(delim)) {
        i++;
      }
      if (i < lines.length) i++;
      continue;
    }
    break;
  }

  // Skip `from __future__ import ...`
  while (i < lines.length) {
    const trimmed = (lines[i] ?? '').trim();
    if (trimmed === '') {
      i++;
      continue;
    }
    if (/^from\s+__future__\s+import\b/u.test(trimmed)) {
      if (trimmed.includes('(') && !trimmed.includes(')')) {
        i++;
        while (i < lines.length && !(lines[i] ?? '').includes(')')) {
          i++;
        }
        if (i < lines.length) i++;
      } else {
        while (i < lines.length && (lines[i] ?? '').trimEnd().endsWith('\\')) {
          i++;
        }
        i++;
      }
      continue;
    }
    break;
  }

  return i;
}

export function parsePythonImports(lines: readonly string[]): ParsedPyImport[] {
  const results: ParsedPyImport[] = [];
  let inDocstring: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (inDocstring) {
      if (trimmed.includes(inDocstring)) inDocstring = null;
      continue;
    }
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const docMatch = /^[rRuUfFbB]{0,2}("""|''')/u.exec(trimmed);
    if (docMatch?.[1]) {
      const after = trimmed.slice(docMatch[0].length);
      if (!after.includes(docMatch[1])) inDocstring = docMatch[1];
      continue;
    }

    // Only top-level imports (column 0)
    if (line.startsWith(' ') || line.startsWith('\t')) continue;

    if (/^from\s+\S+\s+import\b/u.test(trimmed)) {
      let endIdx = i;
      let combined = trimmed;
      if (trimmed.includes('(') && !trimmed.includes(')')) {
        while (
          endIdx + 1 < lines.length &&
          !(lines[endIdx] ?? '').includes(')') &&
          endIdx - i < 40
        ) {
          endIdx++;
          combined += `\n${(lines[endIdx] ?? '').trim()}`;
        }
      }
      const noComments = combined.replace(/#[^\n]*/gu, '');
      const fromMatch = /^from\s+([A-Za-z0-9_.]+)\s+import\s+\(?([\s\S]+?)\)?\s*$/u.exec(
        noComments.trim(),
      );
      if (fromMatch?.[1] && fromMatch[2]) {
        const items = fromMatch[2]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((raw) => {
            const asMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/u.exec(raw);
            if (asMatch?.[1] && asMatch[2]) {
              return { imported: asMatch[1], local: asMatch[2], raw };
            }
            return { imported: raw, local: raw, raw };
          });
        results.push({
          kind: 'from',
          startLineIdx: i,
          endLineIdx: endIdx,
          module: fromMatch[1],
          isFuture: fromMatch[1] === '__future__',
          items,
          isMultiLine: endIdx > i,
          indent: '',
        });
        i = endIdx;
      }
      continue;
    }

    if (/^import\s+/u.test(trimmed)) {
      const noComment = trimmed.replace(/#.*$/u, '').trim();
      const body = noComment.slice('import'.length).trim();
      const parts = body
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const items = parts.map((raw) => {
        const asMatch = /^([A-Za-z0-9_.]+)\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/u.exec(raw);
        if (asMatch?.[1] && asMatch[2]) {
          return { imported: asMatch[1], local: asMatch[2], raw };
        }
        return { imported: raw, local: raw.split('.')[0] ?? raw, raw };
      });
      results.push({
        kind: 'import',
        startLineIdx: i,
        endLineIdx: i,
        module: items[0]?.imported ?? '',
        isFuture: false,
        items,
        isMultiLine: false,
        indent: '',
      });
    }
  }

  return results;
}

function buildMergedPyImportText(
  imp: ParsedPyImport,
  added: readonly string[],
  lines: readonly string[],
  eol: '\r\n' | '\n',
): string {
  const all = [...imp.items.map((it) => it.raw), ...added];
  if (!imp.isMultiLine) {
    return `from ${imp.module} import ${all.join(', ')}`;
  }
  const innerLine = lines[imp.startLineIdx + 1] ?? '';
  const innerIndent = /^(\s+)/u.exec(innerLine)?.[1] ?? '    ';
  const origBlock = lines.slice(imp.startLineIdx, imp.endLineIdx + 1).join('\n');
  const hasTrailingComma = /,\s*\)/u.test(origBlock);
  const formatted = all.map((item, idx) => {
    const comma = idx < all.length - 1 || hasTrailingComma ? ',' : '';
    return `${innerIndent}${item}${comma}`;
  });
  return [`from ${imp.module} import (`, ...formatted, ')'].join(eol);
}

export function planPythonAutoImports(
  sourceText: string,
  specs: readonly SnippetImportSpec[],
): AutoImportPlan {
  const eol = detectEol(sourceText);
  const lines = splitLines(sourceText);
  const parsedImports = parsePythonImports(lines);

  const existingLocals = new Set<string>();
  const existingModules = new Set<string>();
  for (const imp of parsedImports) {
    if (imp.kind === 'import') {
      for (const it of imp.items) {
        existingModules.add(it.imported);
        existingLocals.add(it.local);
      }
    } else {
      for (const it of imp.items) existingLocals.add(it.local);
    }
  }

  const mergeMap = new Map<number, string[]>();
  const newStatements: string[] = [];
  const missing: AutoImportMissingSummary[] = [];

  for (const spec of specs) {
    if (spec.named && spec.named.length > 0) {
      const wantNamed: { raw: string; local: string }[] = [];
      for (const rawItem of spec.named) {
        const parsed = parseNamedSpecItem(rawItem);
        if (existingLocals.has(parsed.local)) continue;
        existingLocals.add(parsed.local);
        wantNamed.push({ raw: parsed.raw, local: parsed.local });
      }
      if (wantNamed.length === 0) continue;

      const mergeIdx = parsedImports.findIndex(
        (imp) => imp.kind === 'from' && imp.module === spec.module && !imp.isFuture,
      );
      if (mergeIdx !== -1) {
        const bucket = mergeMap.get(mergeIdx) ?? [];
        bucket.push(...wantNamed.map((n) => n.raw));
        mergeMap.set(mergeIdx, bucket);
        missing.push({
          module: spec.module,
          symbols: wantNamed.map((n) => n.local),
          statement: `from ${spec.module} import ${wantNamed.map((n) => n.raw).join(', ')}`,
        });
        continue;
      }

      const stmt = `from ${spec.module} import ${wantNamed.map((n) => n.raw).join(', ')}`;
      newStatements.push(stmt);
      missing.push({
        module: spec.module,
        symbols: wantNamed.map((n) => n.local),
        statement: stmt,
      });
      continue;
    }

    const alias = spec.namespace ?? spec.default;
    const localName = alias ?? spec.module.split('.')[0] ?? spec.module;
    if (existingModules.has(spec.module) || (!spec.sideEffect && existingLocals.has(localName))) {
      continue;
    }
    existingModules.add(spec.module);
    existingLocals.add(localName);
    const stmt =
      alias && alias !== spec.module
        ? `import ${spec.module} as ${alias}`
        : `import ${spec.module}`;
    newStatements.push(stmt);
    missing.push({
      module: spec.module,
      symbols: [localName],
      statement: stmt,
    });
  }

  const edits: AutoImportTextEdit[] = [];

  for (const [impIdx, added] of mergeMap.entries()) {
    const imp = parsedImports[impIdx];
    if (!imp) continue;
    const mergedText = buildMergedPyImportText(imp, added, lines, eol);
    const endLineText = lines[imp.endLineIdx] ?? '';
    edits.push({
      range: {
        startLineNumber: imp.startLineIdx + 1,
        startColumn: 1,
        endLineNumber: imp.endLineIdx + 1,
        endColumn: endLineText.length + 1,
      },
      text: mergedText,
    });
  }

  if (newStatements.length > 0) {
    const blockText = newStatements.join(eol);
    const nonFutureImports = parsedImports.filter((imp) => !imp.isFuture);
    const lastImport = nonFutureImports[nonFutureImports.length - 1];
    if (lastImport) {
      const targetLineIdx = lastImport.endLineIdx + 1;
      if (targetLineIdx >= lines.length) {
        const lastLineText = lines[lastImport.endLineIdx] ?? '';
        edits.push({
          range: {
            startLineNumber: lastImport.endLineIdx + 1,
            startColumn: lastLineText.length + 1,
            endLineNumber: lastImport.endLineIdx + 1,
            endColumn: lastLineText.length + 1,
          },
          text: `${eol}${blockText}`,
        });
      } else {
        edits.push({
          range: {
            startLineNumber: targetLineIdx + 1,
            startColumn: 1,
            endLineNumber: targetLineIdx + 1,
            endColumn: 1,
          },
          text: `${blockText}${eol}`,
        });
      }
    } else {
      const headerEndIdx = findPythonHeaderEndLine(lines);
      const isEffectivelyEmpty = lines.every((l) => l.trim() === '');
      if (headerEndIdx >= lines.length) {
        const lastIdx = Math.max(0, lines.length - 1);
        const lastLineText = lines[lastIdx] ?? '';
        const prefix = isEffectivelyEmpty ? '' : eol;
        const suffix = isEffectivelyEmpty ? eol : '';
        edits.push({
          range: {
            startLineNumber: lastIdx + 1,
            startColumn: lastLineText.length + 1,
            endLineNumber: lastIdx + 1,
            endColumn: lastLineText.length + 1,
          },
          text: `${prefix}${blockText}${suffix}`,
        });
      } else {
        const prevLineBlank = headerEndIdx > 0 && (lines[headerEndIdx - 1] ?? '').trim() === '';
        const leading = headerEndIdx > 0 && !prevLineBlank ? eol : '';
        const nextLineBlank = (lines[headerEndIdx] ?? '').trim() === '';
        const trailing = nextLineBlank ? eol : `${eol}${eol}`;
        edits.push({
          range: {
            startLineNumber: headerEndIdx + 1,
            startColumn: 1,
            endLineNumber: headerEndIdx + 1,
            endColumn: 1,
          },
          text: `${leading}${blockText}${trailing}`,
        });
      }
    }
  }

  return { edits, missing };
}

// ---------------------------------------------------------------------------
// Public API: Plan Auto-Imports & Reverse Extract from Selection
// ---------------------------------------------------------------------------
