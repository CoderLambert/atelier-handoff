/**
 * @file 代码片段 O(N) 线性确定性诊断引擎（共享于前端 Studio、服务端校验与 AI snippet_validate）。
 * @implementation 使用无回溯线性扫描检测预算超限、非法 docsUrl、未知 ${expr} 漏转义 error、裸 $var 告警、Transform ReDoS 防护、Surround 缺失与跨层前缀冲突，并提供一键 autoFixBody。
 * @updated 2026-12-30T05:17:00-08:00
 */
import {
  isSafeHttpDocsUrl,
  MAX_SNIPPET_BODY_CHARS,
  MAX_SNIPPET_BODY_LINES,
  MAX_SNIPPET_EXAMPLE_CHARS,
  MAX_SNIPPET_EXAMPLE_LINES,
  normalizeSnippetBody,
  normalizeSnippetPrefixes,
  type PluginSnippetItem,
  type SnippetLayer,
  type SnippetPackFile,
} from './snippet-schema.js';
import { diagnoseSnippetImports } from './snippet-import-diagnostics.js';
import { TEXTMATE_STANDARD_VARIABLES } from './snippet-variables.js';

export const SNIPPET_DIAGNOSTIC_CODES = [
  'SCHEMA_BUDGET_EXCEEDED',
  'DUPLICATE_SNIPPET_ID',
  'INVALID_DOCS_URL',
  'PREFIX_CONFLICT',
  'UNESCAPED_DOLLAR_RISK',
  'INVALID_PLACEHOLDER_SYNTAX',
  'UNSAFE_TRANSFORM_REGEX',
  'MISSING_SURROUND_VAR',
  'EMPTY_EFFECTIVE_SCOPE',
  'INVALID_IMPORT_SPEC',
] as const;

export type SnippetDiagnosticCode = (typeof SNIPPET_DIAGNOSTIC_CODES)[number];

export interface SnippetDiagnostic {
  readonly code: SnippetDiagnosticCode;
  readonly severity: 'error' | 'warning';
  readonly snippetId?: string;
  readonly field?: string;
  readonly line?: number;
  readonly column?: number;
  readonly message: string;
  readonly suggestion: string;
  readonly autoFixBody?: string;
}

export interface PeerSnippetPackIndex {
  readonly packId: string;
  readonly layer: SnippetLayer;
  readonly languages: readonly string[];
  readonly snippets: readonly Pick<
    PluginSnippetItem,
    'id' | 'overridesId' | 'disabled' | 'prefix' | 'scope'
  >[];
}

interface OffsetReplacement {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

function computeLineCol(src: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < offset && i < src.length; i++) {
    if (src[i] === '\n') {
      line++;
      lastNewline = i;
    }
  }
  return { line, column: offset - lastNewline };
}

function findMatchingBrace(src: string, openIdx: number): number {
  let depth = 1;
  for (let i = openIdx + 1; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '$' && src[i + 1] === '{') {
      depth++;
      i++;
      continue;
    }
    if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function applyReplacements(src: string, replacements: readonly OffsetReplacement[]): string {
  if (replacements.length === 0) return src;
  const sorted = [...replacements].sort((a, b) => a.start - b.start);
  let out = '';
  let cursor = 0;
  for (const rep of sorted) {
    if (rep.start < cursor) continue;
    out += src.slice(cursor, rep.start) + rep.text;
    cursor = rep.end;
  }
  out += src.slice(cursor);
  return out;
}

function isQuantifierChar(ch: string | undefined): boolean {
  return ch === '+' || ch === '*' || ch === '?' || ch === '{';
}

/**
 * Linear-time check for nested quantifiers or invalid regex syntax in TextMate transforms
 * (${1/pattern/format/flags}) to prevent ReDoS on the renderer main thread.
 */
function checkTransformRegexSafety(
  pattern: string,
  flags: string,
): { safe: boolean; reason?: string } {
  if (flags && !/^[gimu]+$/u.test(flags)) {
    return { safe: false, reason: `Unsupported regex flags '${flags}' (allowed: g, i, m, u).` };
  }
  if (pattern.length > 256) {
    return { safe: false, reason: 'Transform regex exceeds 256-character safety limit.' };
  }
  // Linear paren-stack check: track whether each open group contains a quantifier.
  const groupHasQuantifier: boolean[] = [];
  let inCharClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '[' && !inCharClass) {
      inCharClass = true;
      continue;
    }
    if (ch === ']' && inCharClass) {
      inCharClass = false;
      continue;
    }
    if (inCharClass) continue;

    if (ch === '(') {
      groupHasQuantifier.push(false);
      continue;
    }
    if (ch === ')') {
      const innerQuantified = groupHasQuantifier.pop() ?? false;
      const nextCh = pattern[i + 1];
      if (innerQuantified && isQuantifierChar(nextCh)) {
        return {
          safe: false,
          reason: 'Nested quantifier in transform regex can trigger catastrophic backtracking.',
        };
      }
      if ((innerQuantified || isQuantifierChar(nextCh)) && groupHasQuantifier.length > 0) {
        groupHasQuantifier[groupHasQuantifier.length - 1] = true;
      }
      continue;
    }
    if (isQuantifierChar(ch) && groupHasQuantifier.length > 0) {
      groupHasQuantifier[groupHasQuantifier.length - 1] = true;
    }
  }
  try {
    new RegExp(pattern, flags);
  } catch (err) {
    return {
      safe: false,
      reason: err instanceof Error ? err.message : 'Invalid regular expression.',
    };
  }
  return { safe: true };
}

function splitUnescapedSlashes(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let braceDepth = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '\\' && i + 1 < input.length) {
      current += ch + input[i + 1];
      i++;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      current += ch;
      continue;
    }
    if (ch === '}' && braceDepth > 0) {
      braceDepth--;
      current += ch;
      continue;
    }
    if (ch === '/' && braceDepth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

export function diagnoseSnippetItem(
  snippet: PluginSnippetItem,
  packLanguages: readonly string[],
): readonly SnippetDiagnostic[] {
  const diagnostics: SnippetDiagnostic[] = [];
  const snippetId = snippet.id;
  const body = normalizeSnippetBody(snippet.body);
  const bodyLines = body.split('\n').length;

  if (body.length > MAX_SNIPPET_BODY_CHARS || bodyLines > MAX_SNIPPET_BODY_LINES) {
    diagnostics.push({
      code: 'SCHEMA_BUDGET_EXCEEDED',
      severity: 'error',
      ...(snippetId ? { snippetId } : {}),
      field: 'body',
      message: `Snippet body (${body.length} chars, ${bodyLines} lines) exceeds limit (${MAX_SNIPPET_BODY_CHARS} chars / ${MAX_SNIPPET_BODY_LINES} lines).`,
      suggestion: 'Trim the snippet body to fit within the schema budget.',
    });
  }

  if (snippet.example !== undefined) {
    const ex = normalizeSnippetBody(snippet.example);
    const exLines = ex.split('\n').length;
    if (ex.length > MAX_SNIPPET_EXAMPLE_CHARS || exLines > MAX_SNIPPET_EXAMPLE_LINES) {
      diagnostics.push({
        code: 'SCHEMA_BUDGET_EXCEEDED',
        severity: 'error',
        ...(snippetId ? { snippetId } : {}),
        field: 'example',
        message: `Snippet example exceeds limit (${MAX_SNIPPET_EXAMPLE_CHARS} chars / ${MAX_SNIPPET_EXAMPLE_LINES} lines).`,
        suggestion: 'Shorten the usage example.',
      });
    }
  }

  if (snippet.docsUrl && !isSafeHttpDocsUrl(snippet.docsUrl)) {
    diagnostics.push({
      code: 'INVALID_DOCS_URL',
      severity: 'error',
      ...(snippetId ? { snippetId } : {}),
      field: 'docsUrl',
      message: `Unsafe docsUrl '${snippet.docsUrl}'.`,
      suggestion: 'Use an http:// or https:// documentation URL without control characters.',
    });
  }

  diagnostics.push(...diagnoseSnippetImports(snippet.imports, snippetId));

  if (snippet.scope && snippet.scope.length > 0 && packLanguages.length > 0) {
    const packSet = new Set(packLanguages);
    const effective = snippet.scope.filter((lang) => packSet.has(lang));
    if (effective.length === 0) {
      diagnostics.push({
        code: 'EMPTY_EFFECTIVE_SCOPE',
        severity: 'error',
        ...(snippetId ? { snippetId } : {}),
        field: 'scope',
        message: `Snippet scope [${snippet.scope.join(', ')}] does not intersect pack languages [${packLanguages.join(', ')}].`,
        suggestion:
          'Align snippet scope with pack languages or omit scope to inherit pack languages.',
      });
    }
  }

  const invalidBraceReplacements: OffsetReplacement[] = [];
  const bareDollarReplacements: OffsetReplacement[] = [];
  const invalidBraceHits: Array<{ offset: number; raw: string }> = [];
  const bareDollarHits: Array<{ offset: number; raw: string }> = [];
  let hasSelectedTextVar = false;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch !== '$') continue;

    const next = body[i + 1];
    if (!next) continue;

    if (next >= '0' && next <= '9') {
      let j = i + 1;
      while (j < body.length) {
        const c = body[j];
        if (!c || c < '0' || c > '9') break;
        j++;
      }
      i = j - 1;
      continue;
    }

    if (next === '{') {
      const closeIdx = findMatchingBrace(body, i + 1);
      if (closeIdx === -1) {
        const pos = computeLineCol(body, i);
        diagnostics.push({
          code: 'INVALID_PLACEHOLDER_SYNTAX',
          severity: 'error',
          ...(snippetId ? { snippetId } : {}),
          field: 'body',
          line: pos.line,
          column: pos.column,
          message: 'Unclosed TextMate placeholder starting with "${".',
          suggestion: 'Close the placeholder with "}" or escape it as "\\${".',
        });
        continue;
      }

      const inner = body.slice(i + 2, closeIdx);
      const digitMatch = /^(\d+)(.*)$/su.exec(inner);
      if (digitMatch) {
        const rest = digitMatch[2] ?? '';
        if (rest.startsWith('/')) {
          const parts = splitUnescapedSlashes(rest.slice(1));
          const pattern = parts[0] ?? '';
          const flags = parts[2] ?? '';
          if (parts.length < 3) {
            const pos = computeLineCol(body, i);
            diagnostics.push({
              code: 'INVALID_PLACEHOLDER_SYNTAX',
              severity: 'error',
              ...(snippetId ? { snippetId } : {}),
              field: 'body',
              line: pos.line,
              column: pos.column,
              message: `Malformed TextMate transform "\${${inner}}".`,
              suggestion: 'Use "${1/pattern/format/flags}" syntax.',
            });
          } else {
            const check = checkTransformRegexSafety(pattern, flags);
            if (!check.safe) {
              const pos = computeLineCol(body, i);
              diagnostics.push({
                code: 'UNSAFE_TRANSFORM_REGEX',
                severity: 'error',
                ...(snippetId ? { snippetId } : {}),
                field: 'body',
                line: pos.line,
                column: pos.column,
                message: `Unsafe transform regex in "\${${inner}}": ${check.reason ?? 'disallowed pattern'}.`,
                suggestion: 'Simplify the regex and avoid nested quantifiers like (a+)+.',
              });
            }
          }
        }
        i = closeIdx;
        continue;
      }

      const varMatch = /^([A-Z][A-Z0-9_]*)(?:(:.*)|(\/.*))?$/su.exec(inner);
      if (varMatch?.[1] && TEXTMATE_STANDARD_VARIABLES.has(varMatch[1])) {
        if (varMatch[1] === 'TM_SELECTED_TEXT') hasSelectedTextVar = true;
        if (varMatch[3]) {
          const parts = splitUnescapedSlashes(varMatch[3].slice(1));
          const check = checkTransformRegexSafety(parts[0] ?? '', parts[2] ?? '');
          if (!check.safe) {
            const pos = computeLineCol(body, i);
            diagnostics.push({
              code: 'UNSAFE_TRANSFORM_REGEX',
              severity: 'error',
              ...(snippetId ? { snippetId } : {}),
              field: 'body',
              line: pos.line,
              column: pos.column,
              message: `Unsafe variable transform regex in "\${${inner}}": ${check.reason ?? 'disallowed pattern'}.`,
              suggestion: 'Simplify the variable transform regex.',
            });
          }
        }
        i = closeIdx;
        continue;
      }

      // Unknown ${expr} (e.g. JS template literal `${response.status}`): Monaco silently eats it!
      invalidBraceHits.push({ offset: i, raw: body.slice(i, closeIdx + 1) });
      invalidBraceReplacements.push({ start: i, end: i + 1, text: '\\$' });
      i = closeIdx;
      continue;
    }

    if ((next >= 'A' && next <= 'Z') || (next >= 'a' && next <= 'z') || next === '_') {
      let j = i + 1;
      while (j < body.length) {
        const c = body[j];
        if (!c || !/[A-Za-z0-9_]/u.test(c)) break;
        j++;
      }
      const ident = body.slice(i + 1, j);
      if (TEXTMATE_STANDARD_VARIABLES.has(ident)) {
        if (ident === 'TM_SELECTED_TEXT') hasSelectedTextVar = true;
      } else {
        bareDollarHits.push({ offset: i, raw: `$${ident}` });
        bareDollarReplacements.push({ start: i, end: i + 1, text: '\\$' });
      }
      i = j - 1;
    }
  }

  if (invalidBraceHits.length > 0) {
    const first = invalidBraceHits[0];
    const pos = first ? computeLineCol(body, first.offset) : { line: 1, column: 1 };
    const autoFixBody = applyReplacements(body, invalidBraceReplacements);
    diagnostics.push({
      code: 'INVALID_PLACEHOLDER_SYNTAX',
      severity: 'error',
      ...(snippetId ? { snippetId } : {}),
      field: 'body',
      line: pos.line,
      column: pos.column,
      message: `Unescaped expression "${first?.raw ?? '${...}'}" is not a valid TextMate placeholder or standard variable and will be stripped on insertion.`,
      suggestion: `Escape literal "$" as "\\$" (e.g., "\\${first?.raw ?? '${...}'}").`,
      autoFixBody,
    });
  }

  if (bareDollarHits.length > 0) {
    const first = bareDollarHits[0];
    const pos = first ? computeLineCol(body, first.offset) : { line: 1, column: 1 };
    const autoFixBody = applyReplacements(body, bareDollarReplacements);
    diagnostics.push({
      code: 'UNESCAPED_DOLLAR_RISK',
      severity: 'warning',
      ...(snippetId ? { snippetId } : {}),
      field: 'body',
      line: pos.line,
      column: pos.column,
      message: `Unescaped variable "${first?.raw ?? '$var'}" may be interpreted by TextMate as an unknown variable.`,
      suggestion: `Escape literal "$" as "\\${first?.raw ?? '$var'}" so it expands verbatim.`,
      autoFixBody,
    });
  }

  if (snippet.supportsSurround && !hasSelectedTextVar) {
    diagnostics.push({
      code: 'MISSING_SURROUND_VAR',
      severity: 'error',
      ...(snippetId ? { snippetId } : {}),
      field: 'supportsSurround',
      message: 'Snippet enables supportsSurround but body does not reference $TM_SELECTED_TEXT.',
      suggestion: 'Include $TM_SELECTED_TEXT (or ${TM_SELECTED_TEXT:$0}) in the snippet body.',
    });
  }

  return diagnostics;
}

export function diagnoseSnippetPack(
  pack: Pick<SnippetPackFile, 'id' | 'languages' | 'snippets'>,
  peers: readonly PeerSnippetPackIndex[],
): readonly SnippetDiagnostic[] {
  const diagnostics: SnippetDiagnostic[] = [];
  const seenIds = new Set<string>();

  for (const snippet of pack.snippets) {
    if (snippet.id) {
      if (seenIds.has(snippet.id)) {
        diagnostics.push({
          code: 'DUPLICATE_SNIPPET_ID',
          severity: 'error',
          snippetId: snippet.id,
          field: 'id',
          message: `Duplicate snippet id '${snippet.id}' in pack '${pack.id}'.`,
          suggestion: 'Assign a unique id to each snippet within the pack.',
        });
      }
      seenIds.add(snippet.id);
    }
    diagnostics.push(...diagnoseSnippetItem(snippet, pack.languages));
  }

  // Build peer prefix index per language for cross-pack conflict detection
  const peerIndex = new Map<string, Array<{ packId: string; layer: SnippetLayer; id?: string }>>();
  for (const peer of peers) {
    if (peer.packId === pack.id) continue;
    for (const item of peer.snippets) {
      if (item.disabled) continue;
      const effectiveLangs =
        item.scope && item.scope.length > 0
          ? item.scope.filter((l) => peer.languages.includes(l))
          : peer.languages;
      for (const lang of effectiveLangs) {
        for (const pref of normalizeSnippetPrefixes(item.prefix)) {
          const key = `${lang}::${pref.toLowerCase()}`;
          const list = peerIndex.get(key) ?? [];
          list.push({
            packId: peer.packId,
            layer: peer.layer,
            ...(item.id ? { id: item.id } : {}),
          });
          peerIndex.set(key, list);
        }
      }
    }
  }

  for (const snippet of pack.snippets) {
    if (snippet.disabled) continue;
    const effectiveLangs =
      snippet.scope && snippet.scope.length > 0
        ? snippet.scope.filter((l) => pack.languages.includes(l))
        : pack.languages;
    for (const lang of effectiveLangs) {
      for (const pref of normalizeSnippetPrefixes(snippet.prefix)) {
        const key = `${lang}::${pref.toLowerCase()}`;
        const hits = peerIndex.get(key);
        if (!hits || hits.length === 0) continue;
        const nonOverrideHits = hits.filter(
          (h) => !snippet.overridesId || h.id !== snippet.overridesId,
        );
        if (nonOverrideHits.length === 0) continue;
        const firstHit = nonOverrideHits[0];
        if (!firstHit) continue;
        diagnostics.push({
          code: 'PREFIX_CONFLICT',
          severity: 'warning',
          ...(snippet.id ? { snippetId: snippet.id } : {}),
          field: 'prefix',
          message: `Prefix '${pref}' for language '${lang}' conflicts with '${firstHit.packId}' (${firstHit.layer}).`,
          suggestion: 'Use a distinct prefix or set overridesId if intentionally overriding.',
        });
      }
    }
  }

  return diagnostics;
}
