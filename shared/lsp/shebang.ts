/**
 * @file 基于首行 Shebang（#!）识别无后缀脚本的 Monaco 语言 ID（Level 4）。
 * @implementation 仅扫描首行前 120 字符 O(1) 匹配常见解释器（bash/sh/zsh/fish/python/node/tsx/deno/bun/ruby/perl/php/lua/elixir），零外部依赖。
 * @updated 2026-12-22T20:30:00-08:00
 */

const SHEBANG_MAX_CHARS = 120;

const INTERPRETER_TO_MONACO: Readonly<Record<string, string>> = {
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ash: 'shell',
  dash: 'shell',
  ksh: 'shell',
  fish: 'fish',
  python: 'python',
  python3: 'python',
  python2: 'python',
  node: 'javascript',
  nodejs: 'javascript',
  tsx: 'typescript',
  deno: 'typescript',
  bun: 'typescript',
  ruby: 'ruby',
  perl: 'perl',
  php: 'php',
  lua: 'lua',
  elixir: 'elixir',
};

function extractInterpreterName(token: string): string {
  const slashIdx = token.lastIndexOf('/');
  const base = (slashIdx >= 0 ? token.slice(slashIdx + 1) : token).toLowerCase();
  if (/^python\d+(?:\.\d+)?$/.test(base)) return 'python';
  return base;
}

export function resolveShebangLanguageId(firstLineOrContent: string): string | null {
  if (!firstLineOrContent.startsWith('#!')) return null;
  const nlIdx = firstLineOrContent.indexOf('\n');
  const rawLine = nlIdx >= 0 ? firstLineOrContent.slice(2, nlIdx) : firstLineOrContent.slice(2);
  if (rawLine.length > SHEBANG_MAX_CHARS) return null;

  const tokens = rawLine.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  const firstToken = tokens[0];
  if (!firstToken) return null;
  const first = extractInterpreterName(firstToken);
  if (first !== 'env') {
    return INTERPRETER_TO_MONACO[first] ?? null;
  }

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok || tok.startsWith('-') || tok.includes('=')) continue;
    const candidate = extractInterpreterName(tok);
    return INTERPRETER_TO_MONACO[candidate] ?? null;
  }
  return null;
}
