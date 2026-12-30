/**
 * @file 提供宿主通用 CodeViewer 的轻量词法语法高亮与 JSON 安全解析/格式化工具。
 * @implementation 纯 TypeScript 零第三方重型依赖，语言识别对齐 shared/lsp 单源语言描述符，支持 JSON/JSONC、HTTP Headers、YAML、HTML/XML 与 JS/TS/Shell 的行级词法着色，并输出统一主题高对比度 Tailwind Token 类名，供宿主与所有 Tier 2 插件共享复用。
 * @updated 2026-12-30T04:09:00-08:00
 */
import { resolveMonacoLanguageId } from '@shared/lsp/languages';

export type CodeTokenKind =
  | 'plain'
  | 'key'
  | 'string'
  | 'number'
  | 'boolean'
  | 'null'
  | 'keyword'
  | 'comment'
  | 'punctuation'
  | 'tag'
  | 'attr';

export interface CodeToken {
  readonly kind: CodeTokenKind;
  readonly text: string;
}

export const CODE_TOKEN_CLASS: Readonly<Record<CodeTokenKind, string>> = {
  plain: 'text-foreground',
  key: 'text-sky-700 dark:text-sky-300',
  string: 'text-emerald-700 dark:text-emerald-300',
  number: 'text-amber-700 dark:text-amber-300',
  boolean: 'text-violet-700 dark:text-violet-300 font-medium',
  null: 'text-rose-600 dark:text-rose-400 italic',
  keyword: 'text-purple-700 dark:text-purple-300 font-medium',
  comment: 'text-muted-foreground italic',
  punctuation: 'text-muted-foreground',
  tag: 'text-blue-700 dark:text-blue-300',
  attr: 'text-amber-700 dark:text-amber-300',
};

const MONACO_TO_CODE_VIEWER_LANG: Readonly<Record<string, string>> = {
  typescript: 'ts',
  javascript: 'js',
  shell: 'bash',
  plaintext: 'text',
};

export function resolveCodeLanguage(language?: string, filePath?: string): string {
  const normalized = language?.trim().toLowerCase();
  if (normalized) {
    if (normalized === 'application/json' || normalized.endsWith('+json')) return 'json';
    if (normalized === 'jsonc') return 'json';
    if (normalized === 'yml') return 'yaml';
    if (normalized === 'headers' || normalized === 'http-headers') return 'http-headers';
    return normalized;
  }
  if (filePath) {
    const ext = filePath.split('.').pop()?.toLowerCase();
    if (ext === 'xml' || ext === 'svg') return 'xml';
    const monacoLang = resolveMonacoLanguageId(filePath);
    return MONACO_TO_CODE_VIEWER_LANG[monacoLang] ?? monacoLang;
  }
  return 'text';
}

export type ParsedJsonResult =
  | { readonly ok: true; readonly value: unknown; readonly formatted: string }
  | { readonly ok: false };

const MAX_AUTO_PARSE_JSON_CHARS = 512_000;

export function tryParseJson(code: string): ParsedJsonResult {
  const trimmed = code.trim();
  if (!trimmed || trimmed.length > MAX_AUTO_PARSE_JSON_CHARS) return { ok: false };
  const first = trimmed[0];
  if (
    first !== '{' &&
    first !== '[' &&
    first !== '"' &&
    first !== '-' &&
    !(first !== undefined && first >= '0' && first <= '9') &&
    trimmed !== 'true' &&
    trimmed !== 'false' &&
    trimmed !== 'null'
  ) {
    return { ok: false };
  }
  try {
    const value: unknown = JSON.parse(trimmed);
    return { ok: true, value, formatted: JSON.stringify(value, null, 2) };
  } catch {
    return { ok: false };
  }
}

const JSON_TOKEN_RE =
  /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\b(null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}\[\],:])/gu;

function tokenizeJsonLine(line: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  let lastIndex = 0;
  JSON_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = JSON_TOKEN_RE.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'plain', text: line.slice(lastIndex, match.index) });
    }
    const [full, str, colon, bool, nul, num, punct] = match;
    if (str !== undefined) {
      if (colon !== undefined) {
        tokens.push({ kind: 'key', text: str });
        tokens.push({ kind: 'punctuation', text: colon });
      } else {
        tokens.push({ kind: 'string', text: str });
      }
    } else if (bool !== undefined) {
      tokens.push({ kind: 'boolean', text: bool });
    } else if (nul !== undefined) {
      tokens.push({ kind: 'null', text: nul });
    } else if (num !== undefined) {
      tokens.push({ kind: 'number', text: num });
    } else if (punct !== undefined) {
      tokens.push({ kind: 'punctuation', text: punct });
    } else {
      tokens.push({ kind: 'plain', text: full });
    }
    lastIndex = match.index + full.length;
  }
  if (lastIndex < line.length) {
    tokens.push({ kind: 'plain', text: line.slice(lastIndex) });
  }
  return tokens;
}

function tokenizeHttpHeaderLine(line: string): CodeToken[] {
  const idx = line.indexOf(':');
  if (idx <= 0) return [{ kind: 'plain', text: line }];
  return [
    { kind: 'key', text: line.slice(0, idx) },
    { kind: 'punctuation', text: ':' },
    { kind: 'string', text: line.slice(idx + 1) },
  ];
}

function tokenizeYamlLine(line: string): CodeToken[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('#')) {
    return [{ kind: 'comment', text: line }];
  }
  const keyMatch = /^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+)(:)(\s*)(.*)$/u.exec(line);
  if (keyMatch) {
    const [, indent = '', key = '', colon = ':', space = '', rest = ''] = keyMatch;
    const out: CodeToken[] = [];
    if (indent) out.push({ kind: 'punctuation', text: indent });
    out.push({ kind: 'key', text: key });
    out.push({ kind: 'punctuation', text: colon });
    if (space) out.push({ kind: 'plain', text: space });
    if (rest) {
      if (rest.startsWith('#')) {
        out.push({ kind: 'comment', text: rest });
      } else if (/^(?:true|false)$/u.test(rest)) {
        out.push({ kind: 'boolean', text: rest });
      } else if (/^(?:null|~)$/u.test(rest)) {
        out.push({ kind: 'null', text: rest });
      } else if (/^-?\d+(?:\.\d+)?$/u.test(rest)) {
        out.push({ kind: 'number', text: rest });
      } else {
        out.push({ kind: 'string', text: rest });
      }
    }
    return out;
  }
  return [{ kind: 'plain', text: line }];
}

const MARKUP_TOKEN_RE =
  /(<!--[\s\S]*?-->)|(<\/?[A-Za-z0-9_:-]+)|(\/?>)|(\s+[A-Za-z0-9_:-]+)(=)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/gu;

function tokenizeMarkupLine(line: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  let lastIndex = 0;
  MARKUP_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MARKUP_TOKEN_RE.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'plain', text: line.slice(lastIndex, match.index) });
    }
    const [full, comment, openTag, closeBracket, attrName, eq, str] = match;
    if (comment !== undefined) {
      tokens.push({ kind: 'comment', text: comment });
    } else if (openTag !== undefined) {
      tokens.push({ kind: 'tag', text: openTag });
    } else if (closeBracket !== undefined) {
      tokens.push({ kind: 'tag', text: closeBracket });
    } else if (attrName !== undefined && eq !== undefined) {
      tokens.push({ kind: 'attr', text: attrName });
      tokens.push({ kind: 'punctuation', text: eq });
    } else if (str !== undefined) {
      tokens.push({ kind: 'string', text: str });
    } else {
      tokens.push({ kind: 'plain', text: full });
    }
    lastIndex = match.index + full.length;
  }
  if (lastIndex < line.length) {
    tokens.push({ kind: 'plain', text: line.slice(lastIndex) });
  }
  return tokens;
}

const MAX_HIGHLIGHT_LINE_LENGTH = 4000;

const JS_TS_TOKEN_RE =
  /(\/\/.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(const|let|var|function|return|async|await|import|export|from|type|interface|if|else|for|while|switch|case|break|new|try|catch|throw|class|extends|implements|readonly)\b|\b(true|false)\b|\b(null|undefined)\b|\b(-?\d+(?:\.\d+)?)\b/gu;

const SHELL_TOKEN_RE =
  /(#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(if|then|else|fi|for|in|do|done|while|case|esac|export|local|return|function)\b|\b(true|false)\b|\b(null)\b|\b(-?\d+(?:\.\d+)?)\b/gu;

function tokenizeScriptLine(line: string, pattern: RegExp): CodeToken[] {
  const tokens: CodeToken[] = [];
  let lastIndex = 0;
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'plain', text: line.slice(lastIndex, match.index) });
    }
    const [full, comment, str, kw, bool, nul, num] = match;
    if (comment !== undefined) tokens.push({ kind: 'comment', text: comment });
    else if (str !== undefined) tokens.push({ kind: 'string', text: str });
    else if (kw !== undefined) tokens.push({ kind: 'keyword', text: kw });
    else if (bool !== undefined) tokens.push({ kind: 'boolean', text: bool });
    else if (nul !== undefined) tokens.push({ kind: 'null', text: nul });
    else if (num !== undefined) tokens.push({ kind: 'number', text: num });
    else tokens.push({ kind: 'plain', text: full });
    lastIndex = match.index + full.length;
  }
  if (lastIndex < line.length) {
    tokens.push({ kind: 'plain', text: line.slice(lastIndex) });
  }
  return tokens;
}

export function tokenizeLine(line: string, language: string): readonly CodeToken[] {
  if (!line) return [];
  if (line.length > MAX_HIGHLIGHT_LINE_LENGTH) {
    return [{ kind: 'plain', text: line }];
  }
  switch (language) {
    case 'json':
      return tokenizeJsonLine(line);
    case 'http-headers':
      return tokenizeHttpHeaderLine(line);
    case 'yaml':
      return tokenizeYamlLine(line);
    case 'html':
    case 'xml':
    case 'vue':
      return tokenizeMarkupLine(line);
    case 'js':
    case 'ts':
    case 'jsx':
    case 'tsx':
    case 'javascript':
    case 'typescript':
    case 'javascriptreact':
    case 'typescriptreact':
      return tokenizeScriptLine(line, JS_TS_TOKEN_RE);
    case 'bash':
    case 'sh':
    case 'shell':
      return tokenizeScriptLine(line, SHELL_TOKEN_RE);
    default:
      return [{ kind: 'plain', text: line }];
  }
}
