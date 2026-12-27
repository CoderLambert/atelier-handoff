/**
 * @file 文件树一键展开目录树的状态合并与异步编排辅助函数。
 * @implementation 将 Worker 返回的批量目录条目与展开路径无副作用合并进现有 dirCache 与 expanded 集合，并通过双代数守卫安全处理截断提示、异常兜底与刷新/折叠竞态取消。
 * @updated 2026-12-27T11:25:00-06:00
 */
import { normalizeTreePath } from '../file-tree-navigation';
import type { PluginMessageKey } from '../i18n';
import type { DirEntry, ListDirTreeResponse } from '../types';

export interface ExpandedDirTreeMergeResult {
  readonly dirCache: Record<string, readonly DirEntry[]>;
  readonly expanded: Set<string>;
}

export interface RunExpandAllFoldersOptions {
  readonly refreshGenRef: { readonly current: number };
  readonly expandAllGenRef: { current: number };
  readonly getDirCache: () => Readonly<Record<string, readonly DirEntry[]>>;
  readonly getExpanded: () => ReadonlySet<string>;
  readonly setDirCache: (next: Record<string, readonly DirEntry[]>) => void;
  readonly setExpanded: (next: Set<string>) => void;
  readonly setError: (message: string) => void;
  readonly setExpandingAll: (busy: boolean) => void;
  readonly fetchDirTree: () => Promise<ListDirTreeResponse | null | undefined>;
  readonly toast: (opts: { message: string; tone: 'info'; durationMs: number }) => void;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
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

  if (typeof response?.dir === 'string' && response.dir.trim()) {
    const cleanRoot = normalizeTreePath(response.dir);
    if (cleanRoot) {
      const parts = cleanRoot.split('/');
      let acc = '';
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        nextExpanded.add(acc);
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

export function collapseSubfoldersInSet(
  prevExpanded: ReadonlySet<string>,
  dirPath: string,
): Set<string> {
  const clean = normalizeTreePath(dirPath);
  const next = new Set<string>();
  for (const item of prevExpanded) {
    if (clean) {
      if (item === clean || item.startsWith(`${clean}/`)) continue;
    } else if (item !== '') {
      continue;
    }
    next.add(item);
  }
  next.add('');
  return next;
}

export async function runExpandAllFolders(options: RunExpandAllFoldersOptions): Promise<void> {
  const {
    refreshGenRef,
    expandAllGenRef,
    getDirCache,
    getExpanded,
    setDirCache,
    setExpanded,
    setError,
    setExpandingAll,
    fetchDirTree,
    toast,
    t,
  } = options;

  const gen = refreshGenRef.current;
  const expandGen = expandAllGenRef.current + 1;
  expandAllGenRef.current = expandGen;
  setExpandingAll(true);
  try {
    const res = await fetchDirTree();
    if (refreshGenRef.current !== gen || expandAllGenRef.current !== expandGen) return;
    const merged = mergeExpandedDirTree(getDirCache(), getExpanded(), res);
    setDirCache(merged.dirCache);
    setExpanded(merged.expanded);
    setError('');
    if (res?.truncated) {
      const count = res.dirCount ?? res.expandedPaths?.length ?? 0;
      toast({
        message: t('explorer.expandAllTruncated', { count }),
        tone: 'info',
        durationMs: 3200,
      });
    }
  } catch (err) {
    if (refreshGenRef.current === gen && expandAllGenRef.current === expandGen) {
      setError(err instanceof Error ? err.message : String(err));
    }
  } finally {
    if (refreshGenRef.current === gen && expandAllGenRef.current === expandGen) {
      setExpandingAll(false);
    }
  }
}
