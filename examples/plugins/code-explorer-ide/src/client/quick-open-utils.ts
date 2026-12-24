/**
 * @file Code Explorer IDE Quick Open (⌘P) 模糊匹配、评分排序与 :line:col 解析纯函数模块。
 * @implementation 零外部依赖、纯前端可单测；支持路径/文件名模糊子序列匹配与边界/驼峰加权、已打开/Pinned/Git 变更优先排序，以及 path:line[:col] 直达语法解析。
 * @updated 2026-12-22T15:50:00-08:00
 */

import type { OutlineSymbol } from './outline-utils.js';

export interface ParsedQuickOpenQuery {
  readonly fileQuery: string;
  readonly symbolQuery?: string;
  readonly line?: number;
  readonly column?: number;
}

export interface QuickOpenSymbolItem {
  readonly symbol: OutlineSymbol;
  readonly score: number;
  readonly matchedIndices: readonly number[];
}

export interface FuzzyMatchResult {
  readonly score: number;
  readonly matchedIndices: readonly number[];
}

export interface QuickOpenCandidateInput {
  readonly files: readonly string[];
  readonly openPaths: readonly string[];
  readonly activePath: string | null;
  readonly dirtyPaths: ReadonlySet<string>;
  readonly pinnedPaths: readonly string[];
  readonly gitStatusByPath: ReadonlyMap<string, string>;
  readonly query: string;
  readonly limit?: number;
}

export interface QuickOpenScoredItem {
  readonly path: string;
  readonly basename: string;
  readonly dirPath: string;
  readonly score: number;
  readonly basenameMatchedIndices: readonly number[];
  readonly dirMatchedIndices: readonly number[];
  readonly isOpen: boolean;
  readonly isActive: boolean;
  readonly isDirty: boolean;
  readonly isPinned: boolean;
  readonly gitStatus?: string;
}

export interface HighlightSegment {
  readonly text: string;
  readonly hit: boolean;
}

/**
 * Parses `path:line` or `path:line:col` (or `:line` / `:line:col`) syntax.
 */
export function parseQuickOpenQuery(raw: string): ParsedQuickOpenQuery {
  const trimmed = raw.trim();
  if (!trimmed) return { fileQuery: '' };
  if (trimmed.startsWith('@')) {
    return { fileQuery: '', symbolQuery: trimmed.slice(1).trim() };
  }

  const match = /^(.*?):(\d+)(?::(\d+))?$/u.exec(trimmed);
  if (!match) {
    return { fileQuery: trimmed };
  }
  const fileQuery = (match[1] ?? '').trim();
  const parsedLine = Number(match[2]);
  const parsedCol = match[3] !== undefined ? Number(match[3]) : undefined;
  const line = Number.isFinite(parsedLine) && parsedLine >= 1 ? Math.trunc(parsedLine) : undefined;
  const column =
    parsedCol !== undefined && Number.isFinite(parsedCol) && parsedCol >= 1
      ? Math.trunc(parsedCol)
      : undefined;

  return {
    fileQuery,
    ...(line !== undefined ? { line } : {}),
    ...(column !== undefined ? { column } : {}),
  };
}

function isWordBoundary(target: string, index: number): boolean {
  if (index === 0) return true;
  const prev = target.charCodeAt(index - 1);
  // '/', '\', '.', '-', '_', ' '
  if (prev === 47 || prev === 92 || prev === 46 || prev === 45 || prev === 95 || prev === 32) {
    return true;
  }
  const curr = target.charCodeAt(index);
  // camelCase boundary: lowercase followed by uppercase
  if (prev >= 97 && prev <= 122 && curr >= 65 && curr <= 90) {
    return true;
  }
  return false;
}

/**
 * Case-insensitive subsequence fuzzy matcher with boundary, consecutive, and basename weighting.
 */
export function fuzzyMatchPath(query: string, targetPath: string): FuzzyMatchResult | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, matchedIndices: [] };
  const tLower = targetPath.toLowerCase();
  if (q.length > tLower.length) return null;

  const slashIdx = targetPath.lastIndexOf('/');
  const baseStart = slashIdx >= 0 ? slashIdx + 1 : 0;
  const baseLower = tLower.slice(baseStart);

  // Prefer matching purely inside the basename first when possible for sharper highlights.
  const matchFrom = (startOffset: number): FuzzyMatchResult | null => {
    const indices: number[] = [];
    let qi = 0;
    let score = 0;
    let prevMatch = -2;

    for (let ti = startOffset; ti < tLower.length && qi < q.length; ti += 1) {
      if (tLower.charCodeAt(ti) === q.charCodeAt(qi)) {
        indices.push(ti);
        score += 10;
        if (ti === prevMatch + 1) {
          score += 12;
        }
        if (isWordBoundary(targetPath, ti)) {
          score += 15;
        }
        if (ti >= baseStart) {
          score += 8;
        }
        prevMatch = ti;
        qi += 1;
      }
    }
    if (qi < q.length) return null;

    if (baseLower === q) score += 80;
    else if (baseLower.startsWith(q)) score += 45;
    else if (baseLower.includes(q)) score += 20;

    // Gentle penalty for longer paths so closer/shorter matches rank above deep nested ones.
    score -= Math.min(30, targetPath.length * 0.15);
    return { score, matchedIndices: indices };
  };

  const baseResult = matchFrom(baseStart);
  if (baseResult) {
    return {
      score: baseResult.score + 25,
      matchedIndices: baseResult.matchedIndices,
    };
  }
  return matchFrom(0);
}

export function splitHighlightSegments(
  text: string,
  matchedIndices: readonly number[],
): readonly HighlightSegment[] {
  if (!text) return [];
  if (matchedIndices.length === 0) return [{ text, hit: false }];

  const hitSet = new Set(matchedIndices);
  const segments: HighlightSegment[] = [];
  let buf = '';
  let currentHit = hitSet.has(0);

  for (let i = 0; i < text.length; i += 1) {
    const isHit = hitSet.has(i);
    if (isHit !== currentHit) {
      if (buf) segments.push({ text: buf, hit: currentHit });
      buf = text[i] ?? '';
      currentHit = isHit;
    } else {
      buf += text[i] ?? '';
    }
  }
  if (buf) segments.push({ text: buf, hit: currentHit });
  return segments;
}

export function rankQuickOpenCandidates(
  input: QuickOpenCandidateInput,
): readonly QuickOpenScoredItem[] {
  const limit = Math.max(1, Math.min(200, input.limit ?? 60));
  const openRank = new Map<string, number>();
  input.openPaths.forEach((p, idx) => {
    if (p && !openRank.has(p)) openRank.set(p, idx);
  });
  const pinnedSet = new Set(input.pinnedPaths);

  const uniquePaths = new Set<string>();
  for (const p of input.openPaths) if (p) uniquePaths.add(p);
  for (const p of input.pinnedPaths) if (p) uniquePaths.add(p);
  for (const p of input.gitStatusByPath.keys()) if (p) uniquePaths.add(p);
  for (const p of input.files) if (p) uniquePaths.add(p);

  const parsed = parseQuickOpenQuery(input.query);
  const fileQuery = parsed.fileQuery;
  const scored: QuickOpenScoredItem[] = [];

  for (const fullPath of uniquePaths) {
    const slashIdx = fullPath.lastIndexOf('/');
    const baseStart = slashIdx >= 0 ? slashIdx + 1 : 0;
    const base = fullPath.slice(baseStart);
    const dir = slashIdx >= 0 ? fullPath.slice(0, slashIdx) : '';

    const isOpen = openRank.has(fullPath);
    const isActive = input.activePath === fullPath;
    const isDirty = input.dirtyPaths.has(fullPath);
    const isPinned = pinnedSet.has(fullPath);
    const gitStatus = input.gitStatusByPath.get(fullPath);

    if (!fileQuery) {
      let emptyScore = 0;
      if (isActive) emptyScore += 1000;
      else if (isOpen) emptyScore += 800 - (openRank.get(fullPath) ?? 0);
      if (isDirty) emptyScore += 40;
      if (isPinned) emptyScore += 300;
      if (gitStatus) emptyScore += 150;

      scored.push({
        path: fullPath,
        basename: base,
        dirPath: dir,
        score: emptyScore,
        basenameMatchedIndices: [],
        dirMatchedIndices: [],
        isOpen,
        isActive,
        isDirty,
        isPinned,
        ...(gitStatus ? { gitStatus } : {}),
      });
      continue;
    }

    const match = fuzzyMatchPath(fileQuery, fullPath);
    if (!match) continue;

    let finalScore = match.score;
    if (isOpen) finalScore += 25;
    if (isPinned) finalScore += 15;
    if (gitStatus) finalScore += 8;

    const dirIndices: number[] = [];
    const baseIndices: number[] = [];
    for (const idx of match.matchedIndices) {
      if (idx < slashIdx) dirIndices.push(idx);
      else if (idx >= baseStart) baseIndices.push(idx - baseStart);
    }

    scored.push({
      path: fullPath,
      basename: base,
      dirPath: dir,
      score: finalScore,
      basenameMatchedIndices: baseIndices,
      dirMatchedIndices: dirIndices,
      isOpen,
      isActive,
      isDirty,
      isPinned,
      ...(gitStatus ? { gitStatus } : {}),
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.path.localeCompare(b.path);
  });

  return scored.slice(0, limit);
}

export function rankQuickOpenSymbols(
  symbols: readonly OutlineSymbol[],
  symbolQuery: string,
  limit = 100,
): readonly QuickOpenSymbolItem[] {
  const cappedLimit = Math.max(1, Math.min(250, limit));
  const q = symbolQuery.trim();
  if (!q) {
    return symbols.slice(0, cappedLimit).map((symbol) => ({
      symbol,
      score: 0,
      matchedIndices: [],
    }));
  }

  const scored: QuickOpenSymbolItem[] = [];
  for (const symbol of symbols) {
    const match = fuzzyMatchPath(q, symbol.name);
    if (!match) continue;
    scored.push({
      symbol,
      score: match.score,
      matchedIndices: match.matchedIndices,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.symbol.line !== b.symbol.line) return a.symbol.line - b.symbol.line;
    return a.symbol.name.localeCompare(b.symbol.name);
  });

  return scored.slice(0, cappedLimit);
}
