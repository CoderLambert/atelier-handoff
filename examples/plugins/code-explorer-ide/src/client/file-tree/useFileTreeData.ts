/**
 * @file 文件树数据加载、目录缓存、展开折叠与 Git 状态刷新 Hook。
 * @implementation 维护目录缓存、并发代数保护、run.completed 事件自动刷新 Git 状态及折叠/展开操作。
 * @updated 2026-12-27T10:45:00-06:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import { normalizeTreePath } from '../file-tree-navigation';
import type {
  DirEntry,
  GitStatusFile,
  GitStatusResponse,
  ListDirResponse,
  ListDirTreeResponse,
} from '../types';
import { mergeExpandedDirTree } from './expand-all-state';

export interface UseFileTreeDataOptions {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly onResetOverlays: () => void;
  readonly onResetFocus: () => void;
  readonly onCloseContextMenu: () => void;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function useFileTreeData({
  projectId,
  sdk,
  onResetOverlays,
  onResetFocus,
  onCloseContextMenu,
  t,
}: UseFileTreeDataOptions) {
  const [dirCache, setDirCache] = useState<Record<string, readonly DirEntry[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['']));
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set());
  const [expandingAll, setExpandingAll] = useState(false);
  const [gitFiles, setGitFiles] = useState<readonly GitStatusFile[]>([]);
  const [error, setError] = useState('');

  const refreshGenRef = useRef(0);
  const expandAllGenRef = useRef(0);
  const expandedRef = useRef<Set<string>>(expanded);
  expandedRef.current = expanded;
  const dirCacheRef = useRef<Record<string, readonly DirEntry[]>>(dirCache);
  dirCacheRef.current = dirCache;

  const fetchDir = useCallback(
    async (dirPath: string): Promise<readonly DirEntry[]> => {
      const gen = refreshGenRef.current;
      setLoadingDirs((prev) => new Set(prev).add(dirPath));
      try {
        const res = await sdk.worker.call<ListDirResponse>(
          'fs.listDir',
          { dir: dirPath },
          { projectId },
        );
        if (refreshGenRef.current !== gen) return [];
        const entries = Array.isArray(res?.entries) ? res.entries : [];
        setDirCache((prev) => ({ ...prev, [dirPath]: entries }));
        setError('');
        return entries;
      } catch (err) {
        if (refreshGenRef.current === gen) {
          setError(err instanceof Error ? err.message : String(err));
        }
        return [];
      } finally {
        if (refreshGenRef.current === gen) {
          setLoadingDirs((prev) => {
            const next = new Set(prev);
            next.delete(dirPath);
            return next;
          });
        }
      }
    },
    [projectId, sdk],
  );

  const refreshGit = useCallback(async () => {
    const gen = refreshGenRef.current;
    try {
      const status = await sdk.worker.call<GitStatusResponse>('git.status', {}, { projectId });
      if (refreshGenRef.current !== gen) return;
      setGitFiles(Array.isArray(status?.files) ? status.files : []);
    } catch {
      if (refreshGenRef.current === gen) {
        setGitFiles([]);
      }
    }
  }, [projectId, sdk, t]);

  const refreshAll = useCallback(() => {
    refreshGenRef.current += 1;
    expandAllGenRef.current += 1;
    setDirCache({});
    setGitFiles([]);
    setError('');
    setLoadingDirs(new Set());
    setExpandingAll(false);
    setExpanded(new Set(['']));
    onResetOverlays();
    void fetchDir('');
    void refreshGit();
  }, [fetchDir, onResetOverlays, refreshGit]);

  useEffect(() => {
    refreshAll();
    let unsubEvent: (() => void) | null = null;
    let alive = true;
    void sdk.worker
      .onEvent(
        (evt) => {
          if (evt?.event === 'run.completed') void refreshGit();
        },
        { projectId },
      )
      .then((fn) => {
        if (alive) unsubEvent = fn;
        else fn?.();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      unsubEvent?.();
    };
  }, [projectId, refreshAll, refreshGit, sdk]);

  const toggleFolder = useCallback(
    (dirPath: string) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(dirPath)) {
          next.delete(dirPath);
        } else {
          next.add(dirPath);
          if (!dirCacheRef.current[dirPath]) {
            void fetchDir(dirPath);
          }
        }
        return next;
      });
    },
    [fetchDir],
  );

  const expandFolder = useCallback(
    async (dirPath: string) => {
      setExpanded((prev) => {
        if (prev.has(dirPath)) return prev;
        const next = new Set(prev);
        next.add(dirPath);
        return next;
      });
      if (!dirCacheRef.current[dirPath]) {
        await fetchDir(dirPath);
      }
    },
    [fetchDir],
  );

  const collapseFolder = useCallback((dirPath: string) => {
    setExpanded((prev) => {
      if (!prev.has(dirPath)) return prev;
      const next = new Set(prev);
      next.delete(dirPath);
      return next;
    });
  }, []);

  const handleCollapseSubfolders = useCallback(
    (dirPath: string) => {
      const clean = normalizeTreePath(dirPath);
      expandAllGenRef.current += 1;
      setExpandingAll(false);
      onCloseContextMenu();
      setExpanded((prev) => {
        const next = new Set<string>();
        for (const item of prev) {
          if (clean) {
            if (item === clean || item.startsWith(`${clean}/`)) continue;
          } else if (item !== '') {
            continue;
          }
          next.add(item);
        }
        next.add('');
        return next;
      });
    },
    [onCloseContextMenu],
  );

  const handleRefreshFolder = useCallback(
    (dirPath: string) => {
      onCloseContextMenu();
      void Promise.all([fetchDir(normalizeTreePath(dirPath)), refreshGit()]);
    },
    [fetchDir, onCloseContextMenu, refreshGit],
  );

  const handleExpandAll = useCallback(async () => {
    const gen = refreshGenRef.current;
    const expandGen = expandAllGenRef.current + 1;
    expandAllGenRef.current = expandGen;
    setExpandingAll(true);
    try {
      const res = await sdk.worker.call<ListDirTreeResponse>(
        'fs.listDirTree',
        { dir: '' },
        { projectId },
      );
      if (refreshGenRef.current !== gen || expandAllGenRef.current !== expandGen) return;
      const merged = mergeExpandedDirTree(dirCacheRef.current, expandedRef.current, res);
      setDirCache(merged.dirCache);
      setExpanded(merged.expanded);
      setError('');
      if (res?.truncated) {
        const count = res.dirCount ?? res.expandedPaths?.length ?? 0;
        sdk.ui.toast({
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
  }, [projectId, sdk]);

  const handleCollapseAll = useCallback(() => {
    expandAllGenRef.current += 1;
    setExpandingAll(false);
    setExpanded(new Set(['']));
    onResetFocus();
  }, [onResetFocus]);

  return {
    dirCache,
    setDirCache,
    dirCacheRef,
    expanded,
    setExpanded,
    loadingDirs,
    expandingAll,
    gitFiles,
    error,
    refreshGenRef,
    fetchDir,
    refreshGit,
    refreshAll,
    toggleFolder,
    expandFolder,
    collapseFolder,
    handleCollapseSubfolders,
    handleRefreshFolder,
    handleExpandAll,
    handleCollapseAll,
  };
}
