/**
 * @file WorkspaceSearchSurface 的纯数据派生辅助函数（结果分组、扁平化索引与结果过期判断）。
 * @implementation 从 useWorkspaceSearchController 拆离无副作用纯函数，保持控制器 Hook 聚焦状态与异步编排。
 * @updated 2026-12-29T23:45:00-08:00
 */
import type { ExecutedSearchParams, SearchMatch, SearchResult } from '../types';

export interface SearchStaleCheckInput {
  readonly result: SearchResult | null;
  readonly executedParams: ExecutedSearchParams | null;
  readonly engine: 'text' | 'ast';
  readonly isAstEngine: boolean;
  readonly query: string;
  readonly replaceQuery: string;
  readonly includePattern: string;
  readonly excludePattern: string;
  readonly astLanguage: string;
  readonly astDeleteMatch: boolean;
  readonly showReplace: boolean;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly useRegex: boolean;
}

export function computeIsSearchResultStale(input: SearchStaleCheckInput): boolean {
  const { result, executedParams, isAstEngine } = input;
  if (!result || !executedParams) return false;
  return (
    (executedParams.engine ?? 'text') !== input.engine ||
    executedParams.query !== input.query.trim() ||
    executedParams.includePattern !== input.includePattern.trim() ||
    executedParams.excludePattern !== input.excludePattern.trim() ||
    (isAstEngine
      ? executedParams.astLanguage !== input.astLanguage ||
        (input.showReplace &&
          ((executedParams.astReplaceQuery ?? '') !==
            (input.astDeleteMatch ? '' : input.replaceQuery) ||
            Boolean(executedParams.astDeleteMatch) !== input.astDeleteMatch))
      : executedParams.caseSensitive !== input.caseSensitive ||
        executedParams.wholeWord !== input.wholeWord ||
        executedParams.useRegex !== input.useRegex)
  );
}

export function groupSearchMatches(result: SearchResult | null): Array<[string, SearchMatch[]]> {
  const map = new Map<string, SearchMatch[]>();
  const matches = Array.isArray(result?.matches) ? result.matches : [];
  for (const m of matches) {
    const list = map.get(m.path) ?? [];
    list.push(m);
    map.set(m.path, list);
  }
  return [...map.entries()];
}

export function flattenGroupedMatches(
  grouped: ReadonlyArray<readonly [string, readonly SearchMatch[]]>,
): SearchMatch[] {
  const out: SearchMatch[] = [];
  for (const [, list] of grouped) {
    for (const m of list) out.push(m);
  }
  return out;
}

export function buildFlatMatchIndexMap(flatMatches: readonly SearchMatch[]): Map<string, number> {
  const map = new Map<string, number>();
  flatMatches.forEach((m, idx) => map.set(`${m.path}:${m.line}:${m.column}`, idx));
  return map;
}
