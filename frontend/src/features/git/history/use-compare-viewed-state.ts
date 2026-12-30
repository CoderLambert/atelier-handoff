/**
 * @file 持久化分支对比（baseRef...headRef）模式下的文件已审阅（Viewed）状态。
 * @implementation 使用 localStorage 按 projectId 与对比引用对隔离存储已审路径集合，并提供切换、查询与重置方法。
 * @updated 2026-12-29T21:50:00-06:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useGitCompareAiReview } from '@/use-query/git/use-git-compare-ai-review';

function buildStorageKey(projectId: string, baseRef: string, headRef: string): string {
  return `atelier:git-compare-viewed:${projectId}:${baseRef}..${headRef}`;
}

function readViewedPaths(storageKey: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

function writeViewedPaths(storageKey: string, paths: ReadonlySet<string>): void {
  if (typeof window === 'undefined') return;
  try {
    if (paths.size === 0) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(Array.from(paths)));
    }
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

const EMPTY_VIEWED_PATHS = new Set<string>();

export interface CompareViewedState {
  readonly viewedPaths: ReadonlySet<string>;
  readonly toggleViewed: (filePath: string) => boolean;
  readonly isViewed: (filePath: string) => boolean;
  readonly clearViewed: () => void;
}

export function useCompareViewedState(
  projectId: string,
  baseRef: string,
  headRef: string,
  enabled = true,
): CompareViewedState {
  const storageKey = buildStorageKey(projectId, baseRef, headRef);
  const [state, setState] = useState<{ key: string; paths: Set<string> }>(() => ({
    key: storageKey,
    paths: enabled && projectId && baseRef && headRef ? readViewedPaths(storageKey) : new Set(),
  }));
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    if (!enabled || !projectId || !baseRef || !headRef) return;
    setState({ key: storageKey, paths: readViewedPaths(storageKey) });
  }, [enabled, projectId, baseRef, headRef, storageKey]);

  const activePaths = state.key === storageKey ? state.paths : EMPTY_VIEWED_PATHS;

  const toggleViewed = useCallback(
    (filePath: string): boolean => {
      if (!enabled || !filePath) return false;
      const current = stateRef.current;
      const base = current.key === storageKey ? current.paths : readViewedPaths(storageKey);
      const next = new Set(base);
      let nowViewed = false;
      if (next.has(filePath)) {
        next.delete(filePath);
        nowViewed = false;
      } else {
        next.add(filePath);
        nowViewed = true;
      }
      const nextState = { key: storageKey, paths: next };
      stateRef.current = nextState;
      writeViewedPaths(storageKey, next);
      setState(nextState);
      return nowViewed;
    },
    [enabled, storageKey],
  );

  const isViewed = useCallback(
    (filePath: string): boolean => activePaths.has(filePath),
    [activePaths],
  );

  const clearViewed = useCallback(() => {
    writeViewedPaths(storageKey, new Set());
    setState({ key: storageKey, paths: new Set() });
  }, [storageKey]);

  return { viewedPaths: activePaths, toggleViewed, isViewed, clearViewed };
}

export function useCompareAiReviewState(
  projectId: string,
  worktreeId: string,
  baseRef: string,
  headRef: string,
) {
  const [open, setOpen] = useState(false);
  const mutation = useGitCompareAiReview(projectId, worktreeId);

  const { mutate, isPending, data, error } = mutation;
  const toggle = useCallback(() => {
    const next = !open;
    setOpen(next);
    if (
      next &&
      baseRef &&
      headRef &&
      !isPending &&
      (data?.baseRef !== baseRef || data?.headRef !== headRef)
    ) {
      mutate({ baseRef, headRef });
    }
  }, [open, baseRef, headRef, isPending, data?.baseRef, data?.headRef, mutate]);

  const retry = useCallback(() => {
    if (baseRef && headRef) mutate({ baseRef, headRef });
  }, [mutate, baseRef, headRef]);

  return {
    open,
    data,
    isPending,
    error,
    toggle,
    retry,
  };
}

export function usePaneIsNarrow(
  ref: React.RefObject<HTMLElement | null>,
  breakpointPx: number,
): boolean {
  const [isNarrow, setIsNarrow] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === 'number' && width > 0) setIsNarrow(width < breakpointPx);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, breakpointPx]);
  return isNarrow;
}

export function formatCommitDate(commitDate: string | undefined, locale: string): string {
  if (!commitDate) return '';
  const parsed = new Date(commitDate);
  if (Number.isNaN(parsed.getTime())) return commitDate;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
    parsed,
  );
}
