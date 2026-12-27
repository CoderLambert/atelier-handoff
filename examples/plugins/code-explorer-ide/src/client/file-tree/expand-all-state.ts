/**
 * @file 文件树一键展开目录树响应的纯状态合并辅助函数。
 * @implementation 将 Worker 返回的批量目录条目与展开路径无副作用合并进现有 dirCache 与 expanded 集合，保留用户已手动展开的目录。
 * @updated 2026-12-27T10:38:00-06:00
 */
import { normalizeTreePath } from '../file-tree-navigation';
import type { DirEntry, ListDirTreeResponse } from '../types';

export interface ExpandedDirTreeMergeResult {
  readonly dirCache: Record<string, readonly DirEntry[]>;
  readonly expanded: Set<string>;
}

export function mergeExpandedDirTree(
  prevCache: Readonly<Record<string, readonly DirEntry[]>>,
  prevExpanded: ReadonlySet<string>,
  response: ListDirTreeResponse | null | undefined,
): ExpandedDirTreeMergeResult {
  const nextCache: Record<string, readonly DirEntry[]> = { ...prevCache };
  const nextExpanded = new Set<string>(prevExpanded);
  nextExpanded.add('');

  if (response?.dirs && typeof response.dirs === 'object') {
    for (const [rawDir, entries] of Object.entries(response.dirs)) {
      const cleanDir = normalizeTreePath(rawDir);
      if (Array.isArray(entries)) {
        nextCache[cleanDir] = entries;
      }
    }
  }

  if (Array.isArray(response?.expandedPaths)) {
    for (const rawPath of response.expandedPaths) {
      if (typeof rawPath !== 'string') continue;
      nextExpanded.add(normalizeTreePath(rawPath));
    }
  }

  return { dirCache: nextCache, expanded: nextExpanded };
}
