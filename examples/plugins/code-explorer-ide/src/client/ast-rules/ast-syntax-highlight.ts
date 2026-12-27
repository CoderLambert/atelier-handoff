/**
 * @file 零依赖轻量语法高亮分词器（支持 YAML、TypeScript/TSX、JavaScript/JSX、CSS、HTML 与 ast-grep 元变量）。
 * @implementation 供 AST 规则正反例、造规则高亮编辑器与 YAML 预览使用，输出语义化 token 类型（keyword/string/number/comment/tag/key/metavar/func/punct）与 ast-grep test 输出行语义分类。
 * @updated 2026-12-27T12:55:00-08:00
 */
import type { AstRuleLanguage } from '@atelier/plugin-sdk';

export type SyntaxLanguage = AstRuleLanguage | 'yaml';

export type SyntaxTokenKind =
  | 'plain'
  | 'comment'
  | 'string'
  | 'number'
  | 'keyword'
  | 'key'
  | 'tag'
  | 'func'
  | 'metavar'
  | 'punct';

export interface SyntaxToken {
  readonly kind: SyntaxTokenKind;
  readonly text: string;
}

export type TestOutputLineKind = 'pass' | 'fail' | 'warn' | 'meta' | 'plain';

const JS_KEYWORDS = new Set([
  'as',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'from',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'instanceof',
  'interface',
  'let',
  'new',
  'null',
  'of',
  'private',
  'protected',
  'public',
  'readonly',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'type',
  'typeof',
  'undefined',
  'var',
  'void',
  'while',
  'yield',
]);

const YAML_LITERALS = new Set(['true', 'false', 'null', '~', 'yes', 'no']);
const YAML_CODE_VALUE_KEYS = new Set(['pattern', 'fix', 'regex']);

function pushToken(tokens: SyntaxToken[], kind: SyntaxTokenKind, text: string): void {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last && last.kind === kind) {
    tokens[tokens.length - 1] = { kind, text: last.text + text };
  } else {
    tokens.push({ kind, text });
  }
}

function tokenizeCode(source: string, language: AstRuleLanguage): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  const isMarkup = language === 'html';
  const isCss = language === 'css';
  const tokenRe =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\$\$\$[A-Z0-9_]*|\$[A-Z][A-Z0-9_]*|<\/?[A-Za-z][A-Za-z0-9.:-]*|\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|ms|s)?\b|\b[A-Za-z_$][A-Za-z0-9_$-]*\b(?=\s*\()|\b[A-Za-z_$][A-Za-z0-9_-]*\b|[{}()[\].,:;?!=<>+\-*/&|^~]+)/gu;

  let lastIdx = 0;
  for (const match of source.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIdx) {
      pushToken(tokens, 'plain', source.slice(lastIdx, idx));
    }
    const text = match[0];
    let kind: SyntaxTokenKind = 'plain';
    if (text.startsWith('//') || text.startsWith('/*') || text.startsWith('<!--')) {
      kind = 'comment';
    } else if (text.startsWith('"') || text.startsWith("'") || text.startsWith('`')) {
      kind = 'string';
    } else if (text.startsWith('$$$') || /^\$[A-Z]/u.test(text)) {
      kind = 'metavar';
    } else if (text.startsWith('<')) {
      kind = 'tag';
    } else if (/^\d/u.test(text)) {
      kind = 'number';
    } else if (isCss && /^[a-z-]+$/u.test(text) && source[idx + text.length] === ':') {
      kind = 'key';
    } else if (isMarkup && /^[A-Za-z-]+$/u.test(text) && source[idx + text.length] === '=') {
      kind = 'key';
    } else if (!isCss && !isMarkup && JS_KEYWORDS.has(text)) {
      kind = 'keyword';
    } else if (
      !isCss &&
      !isMarkup &&
      /^[A-Za-z_$]/u.test(text) &&
      source[idx + text.length] === '('
    ) {
      kind = 'func';
    } else if (/^[{}()[\].,:;?!=<>+\-*/&|^~]+$/u.test(text)) {
      kind = 'punct';
    }
    pushToken(tokens, kind, text);
    lastIdx = idx + text.length;
  }
  if (lastIdx < source.length) {
    pushToken(tokens, 'plain', source.slice(lastIdx));
  }
  return tokens;
}

function tokenizeYamlLine(line: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  if (/^\s*#/u.test(line)) {
    return [{ kind: 'comment', text: line }];
  }
  if (/^\s*---\s*$/u.test(line)) {
    return [{ kind: 'punct', text: line }];
  }

  let rest = line;
  let matchedKey = '';
  const keyMatch = /^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+)(:)(\s*)/u.exec(rest);
  if (keyMatch) {
    matchedKey = keyMatch[2] ?? '';
    pushToken(tokens, 'punct', keyMatch[1] ?? '');
    pushToken(tokens, 'key', matchedKey);
    pushToken(tokens, 'punct', (keyMatch[3] ?? '') + (keyMatch[4] ?? ''));
    rest = rest.slice(keyMatch[0].length);
  } else {
    const listMatch = /^(\s*-\s+)/u.exec(rest);
    if (listMatch) {
      pushToken(tokens, 'punct', listMatch[1] ?? '');
      rest = rest.slice(listMatch[0].length);
    }
  }

  if (!rest) return tokens;

  const trimmed = rest.trim();
  if (trimmed.startsWith('#')) {
    pushToken(tokens, 'comment', rest);
    return tokens;
  }
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    pushToken(tokens, 'string', rest);
    return tokens;
  }
  if (YAML_LITERALS.has(trimmed.toLowerCase())) {
    pushToken(tokens, 'keyword', rest);
    return tokens;
  }
  if (/^-?\d+(?:\.\d+)?$/u.test(trimmed)) {
    pushToken(tokens, 'number', rest);
    return tokens;
  }

  // Highlight inline code patterns/fixes (e.g. pattern: console.debug($$$A))
  if (YAML_CODE_VALUE_KEYS.has(matchedKey)) {
    for (const tok of tokenizeCode(rest, 'typescript')) {
      pushToken(tokens, tok.kind, tok.text);
    }
    return tokens;
  }

  // Highlight ast-grep metavariables ($VAR / $$$ARGS) or scalar strings
  const metaRe = /(\$\$\$[A-Z0-9_]*|\$[A-Z][A-Z0-9_]*)/gu;
  let lastIdx = 0;
  let hasMeta = false;
  for (const match of rest.matchAll(metaRe)) {
    hasMeta = true;
    const idx = match.index ?? 0;
    if (idx > lastIdx) {
      pushToken(tokens, 'string', rest.slice(lastIdx, idx));
    }
    pushToken(tokens, 'metavar', match[0]);
    lastIdx = idx + match[0].length;
  }
  if (lastIdx < rest.length) {
    pushToken(tokens, hasMeta || matchedKey ? 'string' : 'plain', rest.slice(lastIdx));
  }
  return tokens;
}

export function tokenizeAstSnippet(source: string, language: SyntaxLanguage): SyntaxToken[] {
  if (!source) return [];
  if (language === 'yaml') {
    const lines = source.split('\n');
    const tokens: SyntaxToken[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (i > 0) pushToken(tokens, 'plain', '\n');
      for (const tok of tokenizeYamlLine(lines[i] ?? '')) {
        pushToken(tokens, tok.kind, tok.text);
      }
    }
    return tokens;
  }
  return tokenizeCode(source, language);
}

export function classifyTestOutputLine(line: string): TestOutputLineKind {
  const trimmed = line.trim();
  if (!trimmed) return 'plain';
  if (/^(?:FAIL|Error:)/u.test(trimmed) || /\[(?:Noisy|Missing)\]/u.test(trimmed)) {
    return 'fail';
  }
  if (/^(?:PASS|ok\b)/u.test(trimmed) || /\b0 failed\b/u.test(trimmed)) {
    return 'pass';
  }
  if (/^(?:Help:|See also:)/u.test(trimmed)) {
    return 'meta';
  }
  if (/warning/iu.test(trimmed)) {
    return 'warn';
  }
  return 'plain';
}
