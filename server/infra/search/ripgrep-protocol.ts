/**
 * @file Ripgrep CLI 参数构造与 NDJSON 匹配行解析纯函数模块。
 * @implementation 通过 `--` 隔离查询参数与 `--glob=` 防止 flag 注入，将默认排除规则置于末尾确保不可被 `include` 覆盖，并按行复用 Buffer 换算 UTF-16 列号。
 * @updated 2026-12-26T07:30:00-06:00
 */
import { relative, resolve, sep } from 'node:path';
import type { RipgrepSearchMatch } from './types.js';

export const DEFAULT_EXCLUDED_GLOBS = [
  '!.git/**',
  '!**/.git/**',
  '!node_modules/**',
  '!**/node_modules/**',
  '!.env',
  '!.env.*',
  '!**/.env',
  '!**/.env.*',
] as const;

const MAX_PREVIEW_CHARS = 180;
function splitGlobList(raw: string | undefined): string[] {
  if (!raw) return [];
  const items: string[] = [];
  let current = '';
  let braceDepth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '{') {
      braceDepth += 1;
      current += ch;
    } else if (ch === '}' && braceDepth > 0) {
      braceDepth -= 1;
      current += ch;
    } else if (ch === ',' && braceDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) items.push(trimmed);
      current = '';
    } else if (ch !== undefined) {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail) items.push(tail);
  return items;
}

export function utf8ByteOffsetToCharIndex(text: string, byteOffset: number, buf?: Buffer): number {
  if (byteOffset <= 0) return 0;
  const lineBuf = buf ?? Buffer.from(text, 'utf8');
  if (byteOffset >= lineBuf.length) return text.length;
  return lineBuf.subarray(0, byteOffset).toString('utf8').length;
}

export function isMultilineRipgrepQuery(query: string, regex = false): boolean {
  if (query.includes('\n') || query.includes('\r')) return true;
  if (!regex) return false;
  return /(?:^|[^\\])(?:\\\\)*\\(?:n|r|s|R)/u.test(query);
}

export function buildRipgrepArgs(options: {
  readonly query: string;
  readonly caseSensitive?: boolean;
  readonly regex?: boolean;
  readonly wholeWord?: boolean;
  readonly include?: string;
  readonly exclude?: string;
}): string[] {
  const normalizedQuery = options.query.replace(/\r\n/gu, '\n');
  const args: string[] = [
    '--json',
    '--no-heading',
    '--with-filename',
    '--line-number',
    '--column',
    '--max-filesize',
    '256K',
  ];

  args.push(options.caseSensitive ? '--case-sensitive' : '--ignore-case');
  if (!options.regex) {
    args.push('--fixed-strings');
  }
  if (options.wholeWord) {
    args.push('--word-regexp');
  }
  if (isMultilineRipgrepQuery(normalizedQuery, Boolean(options.regex))) {
    args.push('--multiline', '--crlf');
  }

  // Emit user include -> user exclude -> default exclusions LAST so later ripgrep
  // `--glob=` flags always take precedence and cannot be bypassed by `include: '**/*'`.
  for (const glob of splitGlobList(options.include)) {
    if (glob.startsWith('!')) {
      const clean = glob.slice(1).trim();
      if (clean) args.push(`--glob=!${clean}`);
    } else if (glob) {
      args.push(`--glob=${glob}`);
    }
  }
  for (const glob of splitGlobList(options.exclude)) {
    const clean = glob.replace(/^!/u, '');
    if (clean) args.push(`--glob=!${clean}`);
  }
  for (const glob of DEFAULT_EXCLUDED_GLOBS) {
    args.push(`--glob=${glob}`);
  }

  // Terminate options before query so patterns starting with `-` are never treated as CLI flags.
  args.push('--', normalizedQuery, '.');
  return args;
}

function normalizeRelativeMatchPath(projectRoot: string, rawPath: string): string | null {
  const cleaned = rawPath.replace(/\\/gu, '/').replace(/^\.\//u, '');
  if (!cleaned || cleaned.startsWith('/') || cleaned.startsWith('../') || cleaned === '..') {
    return null;
  }
  const abs = resolve(projectRoot, cleaned);
  const rel = relative(projectRoot, abs);
  if (!rel || rel.startsWith('..') || rel.includes(`..${sep}`)) {
    return null;
  }
  return rel.replace(/\\/gu, '/');
}

interface RipgrepSubmatchJson {
  readonly match?: { readonly text?: string };
  readonly start?: number;
  readonly end?: number;
}

interface RipgrepMatchDataJson {
  readonly path?: { readonly text?: string };
  readonly lines?: { readonly text?: string };
  readonly line_number?: number;
  readonly submatches?: readonly RipgrepSubmatchJson[];
  readonly stats?: { readonly searches?: number };
}

interface RipgrepEventJson {
  readonly type?: string;
  readonly data?: RipgrepMatchDataJson;
}

export function parseRipgrepJsonLine(
  line: string,
  projectRoot: string,
  isPathAllowed?: (relativePath: string) => boolean,
): {
  readonly path?: string;
  readonly matches: readonly RipgrepSearchMatch[];
  readonly summarySearches?: number;
} | null {
  if (!line.trim()) return null;
  let parsed: RipgrepEventJson;
  try {
    parsed = JSON.parse(line) as RipgrepEventJson;
  } catch {
    return null;
  }
  if (parsed.type === 'summary' && typeof parsed.data?.stats?.searches === 'number') {
    return { matches: [], summarySearches: parsed.data.stats.searches };
  }
  if (parsed.type !== 'match' || !parsed.data) return null;

  const rawPath = parsed.data.path?.text;
  const lineNumber = parsed.data.line_number;
  const rawLineText = parsed.data.lines?.text;
  const submatches = parsed.data.submatches;
  if (
    typeof rawPath !== 'string' ||
    typeof lineNumber !== 'number' ||
    typeof rawLineText !== 'string' ||
    !Array.isArray(submatches)
  ) {
    return null;
  }

  const relPath = normalizeRelativeMatchPath(projectRoot, rawPath);
  if (!relPath) return null;
  if (isPathAllowed && !isPathAllowed(relPath)) return null;

  const cleanLine = rawLineText.replace(/\r?\n$/u, '');
  const lineBuf = Buffer.from(cleanLine, 'utf8');
  const firstLine = cleanLine.includes('\n')
    ? (cleanLine.split(/\r?\n/u)[0] ?? cleanLine)
    : cleanLine;
  const preview = firstLine.trim().slice(0, MAX_PREVIEW_CHARS);
  const hits: RipgrepSearchMatch[] = [];

  for (const sub of submatches) {
    const startByte = typeof sub.start === 'number' ? sub.start : 0;
    const endByte = typeof sub.end === 'number' ? sub.end : startByte;
    const startChar = utf8ByteOffsetToCharIndex(cleanLine, startByte, lineBuf);
    const endChar = utf8ByteOffsetToCharIndex(cleanLine, endByte, lineBuf);
    const matchText =
      typeof sub.match?.text === 'string'
        ? sub.match.text
        : cleanLine.slice(startChar, Math.max(startChar, endChar));
    hits.push({
      path: relPath,
      line: Math.max(1, lineNumber),
      column: startChar + 1,
      matchText,
      matchLength: Math.max(0, endChar - startChar),
      preview,
    });
  }

  return { path: relPath, matches: hits };
}
