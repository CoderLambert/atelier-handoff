/**
 * @file Code Explorer IDE Worker 零依赖全局搜索与替换纯函数工具集。
 * @implementation 提供支持逗号分隔与花括号分组的轻量 glob 过滤、Unicode 词边界全词匹配与多行（LF/CRLF）正则构造、全文多行匹配定位，以及严格保留原始 CRLF/LF 行尾符的单条与全文件安全替换引擎。
 * @updated 2026-12-26T00:30:00-06:00
 */

function escapeRegexLiteral(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/**
 * Detect whether a search query can span multiple lines (literal newline or regex newline/whitespace escape).
 */
export function isMultilineQuery(query, regex = false) {
  const raw = typeof query === 'string' ? query : '';
  if (!raw) return false;
  if (raw.includes('\n') || raw.includes('\r')) return true;
  if (regex && /(?:\\n|\\r|\\s|\\R)/u.test(raw)) return true;
  return false;
}

/**
 * Split a comma-separated glob list while preserving commas inside `{a,b}` brace groups.
 * Example: `"*.{ts,tsx}, src/components/**"` -> `["*.{ts,tsx}", "src/components/**"]`.
 */
const MAX_REGEX_LENGTH = 512;
const MAX_GLOB_LENGTH = 256;
const MAX_GLOB_PATTERNS = 32;
const MAX_GLOB_BRACE_DEPTH = 3;
const MAX_GLOB_WILDCARDS = 12;

function isQuantifierChar(ch) {
  return ch === '+' || ch === '*' || ch === '{';
}

function assertSafeRegexPattern(pattern) {
  if (pattern.length > MAX_REGEX_LENGTH) {
    throw new Error(`Regex pattern exceeds maximum allowed length (${MAX_REGEX_LENGTH}).`);
  }
  // Detect nested quantifiers (e.g. (a+)+, (a*)*, ([a-z]+){2,}) and quantified alternation groups.
  let inCharClass = false;
  const groupStack = [];
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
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
      if (groupStack.length > 0) {
        groupStack[groupStack.length - 1].hasAlternation = true;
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
      if (closed && groupStack.length > 0 && (closed.hasQuantifier || groupQuantified)) {
        groupStack[groupStack.length - 1].hasQuantifier = true;
      }
      continue;
    }
    if (isQuantifierChar(ch)) {
      if (groupStack.length > 0) {
        groupStack[groupStack.length - 1].hasQuantifier = true;
      }
    }
  }
}

export function parseGlobPatterns(raw) {
  if (typeof raw !== 'string') return [];
  const patterns = [];
  let current = '';
  let braceDepth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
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

function globSegmentToRegex(pattern, depth = 0) {
  if (depth > MAX_GLOB_BRACE_DEPTH) {
    return null;
  }
  let out = '';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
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
        const alternatives = [];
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

/**
 * Compile a single VS Code-style glob pattern into a path matcher function.
 * - Normalizes backslashes and leading `./` or `/`.
 * - Trailing `/` matches everything inside that directory (`dir/**`).
 * - Patterns without `/` match either the full path or any basename (`*.ts` matches `src/a.ts`).
 */
export function compileGlobPattern(rawPattern) {
  let normalized = String(rawPattern || '')
    .trim()
    .replace(/\\/gu, '/')
    .replace(/^\.\//u, '')
    .replace(/^\/+/u, '');
  if (!normalized || normalized.length > MAX_GLOB_LENGTH) return () => false;

  // Collapse redundant consecutive wildcards (`***` -> `**`, `**/**` -> `**`) to avoid ReDoS.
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

  return (candidatePath) => {
    const clean = String(candidatePath || '')
      .replace(/\\/gu, '/')
      .replace(/^\.\//u, '')
      .replace(/^\/+/u, '');
    if (!clean) return false;
    return re.test(clean);
  };
}

export function createPathFilter(includeRaw, excludeRaw) {
  const includePatterns = parseGlobPatterns(includeRaw).map(compileGlobPattern);
  const excludePatterns = parseGlobPatterns(excludeRaw).map(compileGlobPattern);

  return {
    hasInclude: includePatterns.length > 0,
    hasExclude: excludePatterns.length > 0,
    matchesPath(relPath) {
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

/**
 * Build a global RegExp for search/replace honoring caseSensitive, regex, wholeWord, and multiline LF/CRLF matching.
 */
export function buildSearchRegex({
  query,
  caseSensitive = false,
  regex = false,
  wholeWord = false,
}) {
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
    throw new Error(`Invalid regex pattern: ${String(err?.message || err)}`);
  }
}

function computeLineStarts(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i += 1) {
    if (source.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function findLineIndexForOffset(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function extractLinePreview(source, lineStarts, lineIdx) {
  const lineStart = lineStarts[lineIdx] ?? 0;
  const nextLineStart = lineIdx + 1 < lineStarts.length ? lineStarts[lineIdx + 1] : source.length;
  let lineEnd = nextLineStart;
  if (lineEnd > lineStart && source.charCodeAt(lineEnd - 1) === 10) lineEnd -= 1;
  if (lineEnd > lineStart && source.charCodeAt(lineEnd - 1) === 13) lineEnd -= 1;
  return source.slice(lineStart, lineEnd).trim().slice(0, 180);
}

/**
 * Find all non-empty matches across full file content (supports multiline patterns across LF and CRLF files).
 */
export function findAllContentMatches(content, matcher, maxMatches = Infinity) {
  const source = String(content ?? '');
  matcher.lastIndex = 0;
  const hits = [];
  let lineStarts = null;
  let m;
  while ((m = matcher.exec(source)) !== null) {
    if (m[0].length === 0) {
      if (m.index >= source.length) break;
      matcher.lastIndex = m.index + 1;
      continue;
    }
    if (!lineStarts) {
      lineStarts = computeLineStarts(source);
    }
    const lineIdx = findLineIndexForOffset(lineStarts, m.index);
    hits.push({
      line: lineIdx + 1,
      column: m.index - lineStarts[lineIdx] + 1,
      matchText: m[0],
      matchLength: m[0].length,
      preview: extractLinePreview(source, lineStarts, lineIdx),
    });
    if (hits.length >= maxMatches) break;
  }
  return hits;
}

/**
 * Find all non-empty matches on a line using a global RegExp, safely advancing past zero-length hits.
 */
export function findAllLineMatches(lineText, matcher) {
  matcher.lastIndex = 0;
  const hits = [];
  let m;
  while ((m = matcher.exec(lineText)) !== null) {
    if (m[0].length === 0) {
      if (m.index >= lineText.length) break;
      matcher.lastIndex = m.index + 1;
      continue;
    }
    hits.push({
      column: m.index + 1,
      matchText: m[0],
      matchLength: m[0].length,
    });
  }
  return hits;
}

/**
 * Find the first non-empty match on a line using a global RegExp.
 */
export function findFirstLineMatch(lineText, matcher) {
  return findAllLineMatches(lineText, matcher)[0] ?? null;
}

function applyMatchReplacement(matchedText, lineMatcher, replacement, isRegex) {
  if (!isRegex) return replacement;
  // Clone without 'g' flag so single-match replacement expands $1/$& cleanly.
  const singleFlags = lineMatcher.flags.replace(/g/gu, '');
  const singleRe = new RegExp(lineMatcher.source, singleFlags);
  return matchedText.replace(singleRe, replacement);
}

function matchesExpectedText(actual, expected) {
  if (actual === expected) return true;
  return actual.replace(/\r\n?/gu, '\n') === expected.replace(/\r\n?/gu, '\n');
}

/**
 * Replace occurrences in `content` while preserving every line's original `\r\n` or `\n` ending.
 * Supports both single-line and multiline patterns, as well as full-file or exact `singleMatch: { line, column, expectedText? }`.
 */
export function replaceInContent(
  content,
  {
    query,
    replacement = '',
    caseSensitive = false,
    regex = false,
    wholeWord = false,
    singleMatch = null,
  },
) {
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
      const targetOffset = lineStarts[targetLine - 1] + (targetCol - 1);
      matcher.lastIndex = 0;
      let m;
      while ((m = matcher.exec(source)) !== null) {
        if (m.index > targetOffset) break;
        if (m.index === targetOffset) {
          if (expectedText !== null && !matchesExpectedText(m[0], expectedText)) {
            return { content: source, replacements: 0, changed: false };
          }
          const replaced = applyMatchReplacement(m[0], matcher, replaceStr, Boolean(regex));
          const nextContent =
            source.slice(0, m.index) + replaced + source.slice(m.index + m[0].length);
          return { content: nextContent, replacements: 1, changed: nextContent !== source };
        }
        if (m[0].length === 0) {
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
    let m;
    while ((m = matcher.exec(source)) !== null) {
      const matchStr = m[0];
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

  // Split preserving exact line terminators (\r\n or \n) at odd indices.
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
    let m;
    while ((m = matcher.exec(lineText)) !== null) {
      const col = m.index + 1;
      if (col === targetCol) {
        if (expectedText !== null && m[0] !== expectedText) {
          return { content: source, replacements: 0, changed: false };
        }
        const replaced = applyMatchReplacement(m[0], matcher, replaceStr, Boolean(regex));
        parts[partIdx] =
          lineText.slice(0, m.index) + replaced + lineText.slice(m.index + m[0].length);
        replacements = 1;
        break;
      }
      if (m[0].length === 0) {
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
    let m;
    while ((m = matcher.exec(lineText)) !== null) {
      const matchStr = m[0];
      const matchStart = m.index;
      // Guard against zero-length regex matches to prevent infinite loops.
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
