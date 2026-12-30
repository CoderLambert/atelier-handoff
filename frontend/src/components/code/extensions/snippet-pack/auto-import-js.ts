/**
 * @file TS/TSX/JS/JSX 与 Vue SFC 代码片段自动导入解析与合并引擎。
 * @implementation 轻量词法级扫描顶部 import、跳过 shebang/头部注释/use client，支持单行/多行原地合并、import type 隔离、引号/分号风格延续及 Vue `<script>` 块偏移计算。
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
  type ParsedJsImport,
  type ParsedJsNamedItem,
} from './auto-import-shared';

function findJsHeaderEndLine(lines: readonly string[]): number {
  let i = 0;
  if (lines[0]?.startsWith('#!')) {
    i = 1;
  }
  while (i < lines.length) {
    const trimmed = (lines[i] ?? '').trim();
    if (trimmed === '') {
      i++;
      continue;
    }
    if (trimmed.startsWith('//')) {
      i++;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (trimmed.includes('*/')) {
        i++;
        continue;
      }
      i++;
      while (i < lines.length && !(lines[i] ?? '').includes('*/')) {
        i++;
      }
      if (i < lines.length) i++;
      continue;
    }
    if (/^['"]use (?:client|server|strict)['"];?\s*(?:\/\/.*)?$/u.test(trimmed)) {
      i++;
      continue;
    }
    break;
  }
  return i;
}

function parseJsImportClause(
  clause: string,
  isTypeOnly: boolean,
): {
  defaultName?: string;
  namespaceName?: string;
  named: ParsedJsNamedItem[];
} {
  let rest = clause.trim();
  let defaultName: string | undefined;
  let namespaceName: string | undefined;
  const named: ParsedJsNamedItem[] = [];

  const braceStart = rest.indexOf('{');
  const braceEnd = rest.lastIndexOf('}');
  if (braceStart !== -1 && braceEnd > braceStart) {
    const beforeBrace = rest.slice(0, braceStart).replace(/,\s*$/u, '').trim();
    if (beforeBrace && /^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(beforeBrace)) {
      defaultName = beforeBrace;
    }
    const inside = rest.slice(braceStart + 1, braceEnd);
    for (const part of inside.split(',')) {
      const cleaned = part
        .replace(/\/\*[\s\S]*?\*\//gu, '')
        .replace(/\/\/.*$/gmu, '')
        .trim();
      if (!cleaned) continue;
      const item = parseNamedSpecItem(cleaned);
      named.push({ ...item, isType: isTypeOnly || item.isType });
    }
    return { ...(defaultName ? { defaultName } : {}), named };
  }

  const nsMatch =
    /^(?:([A-Za-z_$][A-Za-z0-9_$]*)\s*,\s*)?\*\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)$/u.exec(rest);
  if (nsMatch?.[2]) {
    if (nsMatch[1]) defaultName = nsMatch[1];
    namespaceName = nsMatch[2];
    return {
      ...(defaultName ? { defaultName } : {}),
      namespaceName,
      named,
    };
  }

  rest = rest.replace(/,\s*$/u, '').trim();
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(rest)) {
    defaultName = rest;
  }
  return { ...(defaultName ? { defaultName } : {}), named };
}

export function parseJsImports(lines: readonly string[]): ParsedJsImport[] {
  const results: ParsedJsImport[] = [];
  let inBlockComment = false;
  const startLine = findJsHeaderEndLine(lines);

  for (let i = startLine; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true;
      continue;
    }
    if (trimmed.startsWith('//') || trimmed === '') continue;

    // Stop scanning at the first non-import statement (avoids matching fake `import` lines inside template literals or functions)
    if (!/^import(?:\s|['"{*])/u.test(trimmed) || /^import\s*(?:\(|\.)/u.test(trimmed)) {
      break;
    }

    const indent = /^(\s*)/u.exec(line)?.[1] ?? '';
    let endIdx = i;
    let combined = trimmed;
    const isComplete = (s: string): boolean =>
      /^import\s+['"][^'"]+['"]\s*;?\s*(?:\/\/.*)?$/u.test(s) ||
      /\bfrom\s+['"][^'"]+['"]\s*;?\s*(?:\/\/.*)?$/u.test(s);

    while (!isComplete(combined) && endIdx + 1 < lines.length && endIdx - i < 40) {
      endIdx++;
      combined += `\n${(lines[endIdx] ?? '').trim()}`;
    }

    const stripped = combined.replace(/\/\/[^\n]*$/gmu, '').trim();
    const sideEffectMatch = /^import\s+(['"])([^'"]+)\1\s*(;)?$/u.exec(stripped);
    if (sideEffectMatch?.[1] && sideEffectMatch[2]) {
      results.push({
        startLineIdx: i,
        endLineIdx: endIdx,
        module: sideEffectMatch[2],
        isTypeOnly: false,
        isSideEffect: true,
        named: [],
        isMultiLine: endIdx > i,
        quote: sideEffectMatch[1] === '"' ? '"' : "'",
        hasSemi: Boolean(sideEffectMatch[3]),
        indent,
      });
      i = endIdx;
      continue;
    }

    const fullMatch = /^import\s+(type\s+)?([\s\S]+?)\s+from\s+(['"])([^'"]+)\3\s*(;)?$/u.exec(
      stripped,
    );
    if (fullMatch?.[2] && fullMatch[3] && fullMatch[4]) {
      const isTypeOnly = Boolean(fullMatch[1]);
      const parsedClause = parseJsImportClause(fullMatch[2], isTypeOnly);
      results.push({
        startLineIdx: i,
        endLineIdx: endIdx,
        module: fullMatch[4],
        isTypeOnly,
        isSideEffect: false,
        ...(parsedClause.defaultName ? { defaultName: parsedClause.defaultName } : {}),
        ...(parsedClause.namespaceName ? { namespaceName: parsedClause.namespaceName } : {}),
        named: parsedClause.named,
        isMultiLine: endIdx > i,
        quote: fullMatch[3] === '"' ? '"' : "'",
        hasSemi: Boolean(fullMatch[5]),
        indent,
      });
      i = endIdx;
    }
  }

  return results;
}

function detectJsStyle(imports: readonly ParsedJsImport[]): { quote: "'" | '"'; semi: string } {
  let singleQuotes = 0;
  let doubleQuotes = 0;
  let withSemi = 0;
  let withoutSemi = 0;
  for (const imp of imports) {
    if (imp.quote === '"') doubleQuotes++;
    else singleQuotes++;
    if (imp.hasSemi) withSemi++;
    else withoutSemi++;
  }
  const quote: "'" | '"' = doubleQuotes > singleQuotes ? '"' : "'";
  const semi = withoutSemi > withSemi ? '' : ';';
  return { quote, semi };
}

function buildMergedJsImportText(
  imp: ParsedJsImport,
  addedNamed: readonly string[],
  lines: readonly string[],
  eol: '\r\n' | '\n',
): string {
  const allNamed = [...imp.named.map((n) => n.raw), ...addedNamed];
  const typeKw = imp.isTypeOnly ? 'type ' : '';
  const semi = imp.hasSemi ? ';' : '';
  const defaultPrefix = imp.defaultName ? `${imp.defaultName}, ` : '';

  if (!imp.isMultiLine) {
    return `${imp.indent}import ${typeKw}${defaultPrefix}{ ${allNamed.join(', ')} } from ${imp.quote}${imp.module}${imp.quote}${semi}`;
  }

  // Detect inner indentation and trailing comma from existing multiline import
  const innerLine = lines[imp.startLineIdx + 1] ?? '';
  const innerIndent = /^(\s+)/u.exec(innerLine)?.[1] ?? `${imp.indent}  `;
  const origBlock = lines.slice(imp.startLineIdx, imp.endLineIdx + 1).join('\n');
  const hasTrailingComma = /,\s*\}/u.test(origBlock);
  const formattedItems = allNamed.map((item, idx) => {
    const comma = idx < allNamed.length - 1 || hasTrailingComma ? ',' : '';
    return `${innerIndent}${item}${comma}`;
  });
  return [
    `${imp.indent}import ${typeKw}${defaultPrefix}{`,
    ...formattedItems,
    `${imp.indent}} from ${imp.quote}${imp.module}${imp.quote}${semi}`,
  ].join(eol);
}

export function planJsAutoImports(
  sourceText: string,
  specs: readonly SnippetImportSpec[],
  baseIndent = '',
  eolOverride?: '\r\n' | '\n',
): AutoImportPlan {
  const eol = eolOverride ?? detectEol(sourceText);
  const lines = splitLines(sourceText);
  const parsedImports = parseJsImports(lines);
  const { quote, semi } = detectJsStyle(parsedImports);

  const existingLocals = new Set<string>();
  const existingSideEffects = new Set<string>();
  for (const imp of parsedImports) {
    if (imp.isSideEffect) {
      existingSideEffects.add(imp.module);
      continue;
    }
    if (imp.defaultName) existingLocals.add(imp.defaultName);
    if (imp.namespaceName) existingLocals.add(imp.namespaceName);
    for (const n of imp.named) existingLocals.add(n.local);
  }

  const mergeMap = new Map<number, string[]>();
  const newStatements: string[] = [];
  const missing: AutoImportMissingSummary[] = [];

  for (const spec of specs) {
    if (spec.sideEffect) {
      if (existingSideEffects.has(spec.module)) continue;
      existingSideEffects.add(spec.module);
      const stmt = `${baseIndent}import ${quote}${spec.module}${quote}${semi}`;
      newStatements.push(stmt);
      missing.push({
        module: spec.module,
        symbols: ['(side-effect)'],
        statement: stmt.trim(),
      });
      continue;
    }

    const wantDefault =
      spec.default && !existingLocals.has(spec.default) ? spec.default : undefined;
    const wantNamespace =
      spec.namespace && !existingLocals.has(spec.namespace) ? spec.namespace : undefined;
    const wantNamed: ParsedJsNamedItem[] = [];
    if (spec.named) {
      for (const rawItem of spec.named) {
        const parsed = parseNamedSpecItem(rawItem);
        if (existingLocals.has(parsed.local)) continue;
        existingLocals.add(parsed.local);
        wantNamed.push(parsed);
      }
    }
    if (wantDefault) existingLocals.add(wantDefault);
    if (wantNamespace) existingLocals.add(wantNamespace);

    if (!wantDefault && !wantNamespace && wantNamed.length === 0) {
      continue;
    }

    const specIsTypeOnly = Boolean(spec.isTypeOnly);

    // Try in-place merge when only named bindings are missing
    if (!wantDefault && !wantNamespace && wantNamed.length > 0) {
      const mergeIdx = parsedImports.findIndex(
        (imp) =>
          imp.module === spec.module &&
          !imp.isSideEffect &&
          !imp.namespaceName &&
          imp.named.length > 0 &&
          imp.isTypeOnly === specIsTypeOnly,
      );
      if (mergeIdx !== -1) {
        const bucket = mergeMap.get(mergeIdx) ?? [];
        const rawAdditions = wantNamed.map((n) => n.raw);
        bucket.push(...rawAdditions);
        mergeMap.set(mergeIdx, bucket);
        const typeKw = specIsTypeOnly ? 'type ' : '';
        missing.push({
          module: spec.module,
          symbols: wantNamed.map((n) => n.local),
          statement: `import ${typeKw}{ ${rawAdditions.join(', ')} } from ${quote}${spec.module}${quote}${semi}`,
          ...(specIsTypeOnly ? { isTypeOnly: true } : {}),
        });
        continue;
      }
    }

    const typeKw = specIsTypeOnly ? 'type ' : '';
    const clauses: string[] = [];
    const symbols: string[] = [];
    if (wantDefault) {
      clauses.push(wantDefault);
      symbols.push(wantDefault);
    }
    if (wantNamespace) {
      clauses.push(`* as ${wantNamespace}`);
      symbols.push(`* as ${wantNamespace}`);
    }
    if (wantNamed.length > 0) {
      clauses.push(`{ ${wantNamed.map((n) => n.raw).join(', ')} }`);
      symbols.push(...wantNamed.map((n) => n.local));
    }
    const stmt = `${baseIndent}import ${typeKw}${clauses.join(', ')} from ${quote}${spec.module}${quote}${semi}`;
    newStatements.push(stmt);
    missing.push({
      module: spec.module,
      symbols,
      statement: stmt.trim(),
      ...(specIsTypeOnly ? { isTypeOnly: true } : {}),
    });
  }

  const edits: AutoImportTextEdit[] = [];

  for (const [impIdx, added] of mergeMap.entries()) {
    const imp = parsedImports[impIdx];
    if (!imp) continue;
    const mergedText = buildMergedJsImportText(imp, added, lines, eol);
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
    const lastImport = parsedImports[parsedImports.length - 1];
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
      const headerEndIdx = findJsHeaderEndLine(lines);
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
// Vue SFC Script Block Locator
// ---------------------------------------------------------------------------

interface VueScriptBlock {
  readonly startLineOffset: number; // 0-based line index of first line INSIDE <script>
  readonly content: string;
}

export function findVueScriptBlock(sourceText: string): VueScriptBlock | null {
  const lines = splitLines(sourceText);
  let fallbackBlock: VueScriptBlock | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const openMatch = /^\s*<script\b([^>]*)>/iu.exec(line);
    if (!openMatch) continue;
    const attrs = openMatch[1] ?? '';
    const isSetup = /\bsetup\b/iu.test(attrs);
    // Find closing </script>
    let closeIdx = -1;
    for (let j = i + 1; j < lines.length; j++) {
      if (/^\s*<\/script\s*>/iu.test(lines[j] ?? '')) {
        closeIdx = j;
        break;
      }
    }
    if (closeIdx === -1) continue;
    const block: VueScriptBlock = {
      startLineOffset: i + 1,
      content: lines.slice(i + 1, closeIdx).join(detectEol(sourceText)),
    };
    if (isSetup) return block;
    if (!fallbackBlock) fallbackBlock = block;
  }

  return fallbackBlock;
}

export function planVueAutoImports(
  sourceText: string,
  specs: readonly SnippetImportSpec[],
): AutoImportPlan {
  const block = findVueScriptBlock(sourceText);
  if (!block) return { edits: [], missing: [] };
  const innerPlan = planJsAutoImports(block.content, specs, '', detectEol(sourceText));
  return {
    missing: innerPlan.missing,
    edits: innerPlan.edits.map((edit) => ({
      text: edit.text,
      range: {
        startLineNumber: edit.range.startLineNumber + block.startLineOffset,
        startColumn: edit.range.startColumn,
        endLineNumber: edit.range.endLineNumber + block.startLineOffset,
        endColumn: edit.range.endColumn,
      },
    })),
  };
}

// ---------------------------------------------------------------------------
// Python Parser & Planner
// ---------------------------------------------------------------------------
