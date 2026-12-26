/**
 * @file Code Explorer IDE Worker 零依赖全局搜索与替换纯函数工具集。
 * @implementation 提供支持逗号分隔与花括号分组的轻量 glob 过滤、Unicode 词边界全词匹配与多行（LF/CRLF）正则构造、全文多行匹配定位，以及严格保留原始 CRLF/LF 行尾符的单条与全文件安全替换引擎。
 * @updated 2026-12-26T03:35:00-06:00
 */

export interface PathFilter {
  hasInclude: boolean;
  hasExclude: boolean;
  matchesPath(relPath: string): boolean;
}

export interface SearchRegexOptions {
  query: string;
  caseSensitive?: boolean;
  regex?: boolean;
  wholeWord?: boolean;
}

export interface ContentMatchHit {
  line: number;
  column: number;
  matchText: string;
  matchLength: number;
  preview: string;
}

export interface LineMatchHit {
  column: number;
  matchText: string;
  matchLength: number;
}

export interface SingleMatchTarget {
  line: number;
  column: number;
  expectedText?: string | null;
}

export interface ReplaceInContentOptions {
  query: string;
  replacement?: string;
  caseSensitive?: boolean;
  regex?: boolean;
  wholeWord?: boolean;
  singleMatch?: SingleMatchTarget | null;
}

export interface ReplaceInContentResult {
  content: string;
  replacements: number;
  changed: boolean;
}

function escapeRegexLiteral(text: string): string {
  return String(text).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/**
 * Detect whether a search query can span multiple lines (literal newline or regex newline/whitespace escape).
 */
export function isMultilineQuery(query: unknown, regex = false): boolean {
  const raw = typeof query === 'string' ? query : '';
  if (!raw) return false;
  if (raw.includes('\n') || raw.includes('\r')) return true;
  if (regex && /(?:\\n|\\r|\\s|\\R)/u.test(raw)) return true;
  return false;
}

const MAX_REGEX_LENGTH = 512;
const MAX_GLOB_LENGTH = 256;
const MAX_GLOB_PATTERNS = 32;
const MAX_GLOB_BRACE_DEPTH = 3;
const MAX_GLOB_WILDCARDS = 12;

function isQuantifierChar(ch: string): boolean {
  return ch === '+' || ch === '*' || ch === '{';
}

function assertSafeRegexPattern(pattern: string): void {
  if (pattern.length > MAX_REGEX_LENGTH) {
    throw new Error(`Regex pattern exceeds maximum allowed length (${MAX_REGEX_LENGTH}).`);
  }
  let inCharClass = false;
  const groupStack: Array<{ hasQuantifier: boolean; hasAlternation: boolean }> = [];
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i] ?? '';
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (inCharClass) {
      if (ch === ']') inCharClass = false;
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
      continue;
    }
    if (ch === '(') {
      groupStack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }
    if (ch === '|') {
      const top = groupStack[groupStack.length - 1];
      if (top) {
        top.hasAlternation = true;
      }
      continue;
    }
    if (ch === ')') {
      const closed = groupStack.pop();
      const next = pattern[i + 1];
      const groupQuantified = next !== undefined && isQuantifierChar(next);
      if (closed && groupQuantified && (closed.hasQuantifier || closed.hasAlternation)) {
        throw new Error(
          'Unsafe regex pattern rejected to prevent catastrophic backtracking (ReDoS).',
        );
      }
      const parent = groupStack[groupStack.length - 1];
      if (closed && parent && (closed.hasQuantifier || groupQuantified)) {
        parent.hasQuantifier = true;
      }
      continue;
    }
    if (isQuantifierChar(ch)) {
      const top = groupStack[groupStack.length - 1];
      if (top) {
        top.hasQuantifier = true;
      }
    }
  }
}

export function parseGlobPatterns(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  const patterns: string[] = [];
  let current = '';
  let braceDepth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i] ?? '';
    if (ch === '{') {
      braceDepth += 1;
      current += ch;
    } else if (ch === '}') {
      if (braceDepth > 0) braceDepth -= 1;
      current += ch;
    } else if (ch === ',' && braceDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) {
        patterns.push(trimmed);
        if (patterns.length >= MAX_GLOB_PATTERNS) return patterns;
      }
      current = '';
    } else {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail && patterns.length < MAX_GLOB_PATTERNS) patterns.push(tail);
  return patterns;
}

function globSegmentToRegex(pattern: string, depth = 0): string | null {
  if (depth > MAX_GLOB_BRACE_DEPTH) {
    return null;
  }
  let out = '';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i] ?? '';
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 3;
          continue;
        }
        out += '.*';
        i += 2;
        continue;
      }
      out += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      i += 1;
      continue;
    }
    if (ch === '{') {
      let braceDepth = 1;
      let closeIdx = -1;
      for (let j = i + 1; j < pattern.length; j += 1) {
        if (pattern[j] === '{') braceDepth += 1;
        else if (pattern[j] === '}') {
          braceDepth -= 1;
          if (braceDepth === 0) {
            closeIdx = j;
            break;
          }
        }
      }
      if (closeIdx > i + 1) {
        const rawAlts = parseGlobPatterns(pattern.slice(i + 1, closeIdx));
        const alternatives: string[] = [];
        for (const alt of rawAlts) {
          const compiled = globSegmentToRegex(alt, depth + 1);
          if (compiled === null) return null;
          if (compiled) alternatives.push(compiled);
        }
        if (alternatives.length > 0) {
          out += `(?:${alternatives.join('|')})`;
          i = closeIdx + 1;
          continue;
        }
      }
    }
    out += escapeRegexLiteral(ch);
    i += 1;
  }
  return out;
}

export function compileGlobPattern(rawPattern: unknown): (candidatePath: string) => boolean {
  let normalized = String(rawPattern || '')
    .trim()
    .replace(/\\/gu, '/')
    .replace(/^\.\//u, '')
    .replace(/^\/+/u, '');
  if (!normalized || normalized.length > MAX_GLOB_LENGTH) return () => false;

  normalized = normalized
    .replace(/\*{3,}/gu, '**')
    .replace(/(?:\*\*\/){2,}/gu, '**/')
    .replace(/(?:\/\*\*){2,}/gu, '/**');

  const wildcardCount = (normalized.match(/\*+/gu) || []).length;
  if (wildcardCount > MAX_GLOB_WILDCARDS) return () => false;

  if (normalized.endsWith('/')) {
    normalized = `${normalized}**`;
  }

  const hasSlash = normalized.includes('/');
  const body = globSegmentToRegex(normalized, 0);
  if (!body) return () => false;
  const re = hasSlash ? new RegExp(`^${body}$`, 'iu') : new RegExp(`(?:^|/)${body}$`, 'iu');

  return (candidatePath: string): boolean => {
    const clean = String(candidatePath || '')
      .replace(/\\/gu, '/')
      .replace(/^\.\//u, '')
      .replace(/^\/+/u, '');
    if (!clean) return false;
    return re.test(clean);
  };
}

export function createPathFilter(includeRaw: unknown, excludeRaw: unknown): PathFilter {
  const includePatterns = parseGlobPatterns(includeRaw).map(compileGlobPattern);
  const excludePatterns = parseGlobPatterns(excludeRaw).map(compileGlobPattern);

  return {
    hasInclude: includePatterns.length > 0,
    hasExclude: excludePatterns.length > 0,
    matchesPath(relPath: string): boolean {
      if (excludePatterns.length > 0 && excludePatterns.some((fn) => fn(relPath))) {
        return false;
      }
      if (includePatterns.length > 0 && !includePatterns.some((fn) => fn(relPath))) {
        return false;
      }
      return true;
    },
  };
}

export function buildSearchRegex({
  query,
  caseSensitive = false,
  regex = false,
  wholeWord = false,
}: SearchRegexOptions): RegExp {
  const rawQuery = typeof query === 'string' ? query : '';
  if (!rawQuery) {
    throw new Error('Search query cannot be empty.');
  }
  const normalizedQuery = rawQuery.replace(/\r\n?/gu, '\n');
  if (regex) {
    assertSafeRegexPattern(normalizedQuery);
  }
  const multiline = isMultilineQuery(normalizedQuery, regex);
  const core = regex
    ? normalizedQuery
    : normalizedQuery.includes('\n')
      ? normalizedQuery.split('\n').map(escapeRegexLiteral).join('\\r?\\n')
      : escapeRegexLiteral(normalizedQuery);
  const wrapped = wholeWord ? `(?<![\\p{L}\\p{N}_])(?:${core})(?![\\p{L}\\p{N}_])` : core;
  const flags = `${caseSensitive ? 'g' : 'gi'}${multiline ? 'm' : ''}u`;
  try {
    return new RegExp(wrapped, flags);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid regex pattern: ${msg}`);
  }
}

function computeLineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i += 1) {
    if (source.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function findLineIndexForOffset(lineStarts: readonly number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((lineStarts[mid] ?? 0) <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function extractLinePreview(
  source: string,
  lineStarts: readonly number[],
  lineIdx: number,
): string {
  const lineStart = lineStarts[lineIdx] ?? 0;
  const nextLineStart =
    lineIdx + 1 < lineStarts.length ? (lineStarts[lineIdx + 1] ?? source.length) : source.length;
  let lineEnd = nextLineStart;
  if (lineEnd > lineStart && source.charCodeAt(lineEnd - 1) === 10) lineEnd -= 1;
  if (lineEnd > lineStart && source.charCodeAt(lineEnd - 1) === 13) lineEnd -= 1;
  return source.slice(lineStart, lineEnd).trim().slice(0, 180);
}

export function findAllContentMatches(
  content: unknown,
  matcher: RegExp,
  maxMatches = Infinity,
): ContentMatchHit[] {
  const source = String(content ?? '');
  matcher.lastIndex = 0;
  const hits: ContentMatchHit[] = [];
  let lineStarts: number[] | null = null;
  let m: RegExpExecArray | null;
  while ((m = matcher.exec(source)) !== null) {
    const matched = m[0] ?? '';
    if (matched.length === 0) {
      if (m.index >= source.length) break;
      matcher.lastIndex = m.index + 1;
      continue;
    }
    if (!lineStarts) {
      lineStarts = computeLineStarts(source);
    }
    const lineIdx = findLineIndexForOffset(lineStarts, m.index);
    const lineStart = lineStarts[lineIdx] ?? 0;
    hits.push({
      line: lineIdx + 1,
      column: m.index - lineStart + 1,
      matchText: matched,
      matchLength: matched.length,
      preview: extractLinePreview(source, lineStarts, lineIdx),
    });
    if (hits.length >= maxMatches) break;
  }
  return hits;
}

export function findAllLineMatches(lineText: string, matcher: RegExp): LineMatchHit[] {
  matcher.lastIndex = 0;
  const hits: LineMatchHit[] = [];
  let m: RegExpExecArray | null;
  while ((m = matcher.exec(lineText)) !== null) {
    const matched = m[0] ?? '';
    if (matched.length === 0) {
      if (m.index >= lineText.length) break;
      matcher.lastIndex = m.index + 1;
      continue;
    }
    hits.push({
      column: m.index + 1,
      matchText: matched,
      matchLength: matched.length,
    });
  }
  return hits;
}

export function findFirstLineMatch(lineText: string, matcher: RegExp): LineMatchHit | null {
  return findAllLineMatches(lineText, matcher)[0] ?? null;
}

function applyMatchReplacement(
  matchedText: string,
  lineMatcher: RegExp,
  replacement: string,
  isRegex: boolean,
): string {
  if (!isRegex) return replacement;
  const singleFlags = lineMatcher.flags.replace(/g/gu, '');
  const singleRe = new RegExp(lineMatcher.source, singleFlags);
  return matchedText.replace(singleRe, replacement);
}

function matchesExpectedText(actual: string, expected: string): boolean {
  if (actual === expected) return true;
  return actual.replace(/\r\n?/gu, '\n') === expected.replace(/\r\n?/gu, '\n');
}

export function replaceInContent(
  content: unknown,
  {
    query,
    replacement = '',
    caseSensitive = false,
    regex = false,
    wholeWord = false,
    singleMatch = null,
  }: ReplaceInContentOptions,
): ReplaceInContentResult {
  const source = String(content ?? '');
  const replaceStr = String(replacement ?? '');
  const matcher = buildSearchRegex({ query, caseSensitive, regex, wholeWord });

  if (isMultilineQuery(query, Boolean(regex))) {
    if (singleMatch && typeof singleMatch === 'object') {
      const targetLine = Math.trunc(Number(singleMatch.line) || 0);
      const targetCol = Math.trunc(Number(singleMatch.column) || 0);
      const expectedText =
        typeof singleMatch.expectedText === 'string' ? singleMatch.expectedText : null;
      const lineStarts = computeLineStarts(source);
      if (targetLine < 1 || targetCol < 1 || targetLine > lineStarts.length) {
        return { content: source, replacements: 0, changed: false };
      }
      const targetOffset = (lineStarts[targetLine - 1] ?? 0) + (targetCol - 1);
      matcher.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = matcher.exec(source)) !== null) {
        const matched = m[0] ?? '';
        if (m.index > targetOffset) break;
        if (m.index === targetOffset) {
          if (expectedText !== null && !matchesExpectedText(matched, expectedText)) {
            return { content: source, replacements: 0, changed: false };
          }
          const replaced = applyMatchReplacement(matched, matcher, replaceStr, Boolean(regex));
          const nextContent =
            source.slice(0, m.index) + replaced + source.slice(m.index + matched.length);
          return { content: nextContent, replacements: 1, changed: nextContent !== source };
        }
        if (matched.length === 0) {
          if (m.index >= source.length) break;
          matcher.lastIndex = m.index + 1;
        }
      }
      return { content: source, replacements: 0, changed: false };
    }

    matcher.lastIndex = 0;
    let out = '';
    let lastPos = 0;
    let replacements = 0;
    let m: RegExpExecArray | null;
    while ((m = matcher.exec(source)) !== null) {
      const matchStr = m[0] ?? '';
      const matchStart = m.index;
      if (matchStr.length === 0) {
        if (matchStart >= source.length) break;
        matcher.lastIndex = matchStart + 1;
        continue;
      }
      out += source.slice(lastPos, matchStart);
      out += applyMatchReplacement(matchStr, matcher, replaceStr, Boolean(regex));
      lastPos = matchStart + matchStr.length;
      replacements += 1;
    }
    if (replacements === 0) {
      return { content: source, replacements: 0, changed: false };
    }
    out += source.slice(lastPos);
    return { content: out, replacements, changed: out !== source };
  }

  const parts = source.split(/(\r\n|\n)/u);
  let replacements = 0;

  if (singleMatch && typeof singleMatch === 'object') {
    const targetLine = Math.trunc(Number(singleMatch.line) || 0);
    const targetCol = Math.trunc(Number(singleMatch.column) || 0);
    const expectedText =
      typeof singleMatch.expectedText === 'string' ? singleMatch.expectedText : null;
    const partIdx = (targetLine - 1) * 2;
    if (targetLine < 1 || targetCol < 1 || partIdx >= parts.length) {
      return { content: source, replacements: 0, changed: false };
    }

    const lineText = parts[partIdx] ?? '';
    matcher.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = matcher.exec(lineText)) !== null) {
      const matched = m[0] ?? '';
      const col = m.index + 1;
      if (col === targetCol) {
        if (expectedText !== null && matched !== expectedText) {
          return { content: source, replacements: 0, changed: false };
        }
        const replaced = applyMatchReplacement(matched, matcher, replaceStr, Boolean(regex));
        parts[partIdx] =
          lineText.slice(0, m.index) + replaced + lineText.slice(m.index + matched.length);
        replacements = 1;
        break;
      }
      if (matched.length === 0) {
        matcher.lastIndex += 1;
      }
    }
    const nextContent = replacements > 0 ? parts.join('') : source;
    return { content: nextContent, replacements, changed: nextContent !== source };
  }

  for (let i = 0; i < parts.length; i += 2) {
    const lineText = parts[i] ?? '';
    matcher.lastIndex = 0;
    let lineOut = '';
    let lastPos = 0;
    let lineReplaced = 0;
    let m: RegExpExecArray | null;
    while ((m = matcher.exec(lineText)) !== null) {
      const matchStr = m[0] ?? '';
      const matchStart = m.index;
      if (matchStr.length === 0) {
        if (matchStart >= lineText.length) break;
        matcher.lastIndex = matchStart + 1;
        continue;
      }
      lineOut += lineText.slice(lastPos, matchStart);
      lineOut += applyMatchReplacement(matchStr, matcher, replaceStr, Boolean(regex));
      lastPos = matchStart + matchStr.length;
      lineReplaced += 1;
    }
    if (lineReplaced > 0) {
      lineOut += lineText.slice(lastPos);
      parts[i] = lineOut;
      replacements += lineReplaced;
    }
  }

  const nextContent = replacements > 0 ? parts.join('') : source;
  return { content: nextContent, replacements, changed: nextContent !== source };
}
