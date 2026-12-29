/**
 * @file 展示选中提交的差异详情、压缩文件树与审阅进度。
 * @implementation 采用双栏布局（左侧可折叠压缩文件树 + 右侧按需懒加载 Diff），支持单文件切换/全文件流式双阅读模式持久化、按提交隔离的已审进度及统一守卫下的键盘导航（/、[、J/K、V、Esc）。
 * @updated 2026-12-29T02:32:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronsDown, ChevronsUp, Copy, FileDiff, PanelLeft, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import { isImeComposingKeyEvent, shouldIgnoreLocalShortcut } from '@features/shortcuts';
import { useUiTranslation } from '@/i18n';
import { useGitCommitFiles } from '@/use-query/git/use-git-commit-files';
import type { GitCommit } from '@shared/git/git-workbench';
import { GitDiffLayoutButton } from '../diff';
import type { GitOpenFile } from '../open-file';
import {
  readCommitDetailReadingMode,
  toggleCommitFileViewed,
  writeCommitDetailReadingMode,
  type CommitDetailReadingMode,
  type CommitViewedState,
} from './commit-detail-preferences';
import {
  commitFileKey,
  getAllCollapsedSummaryKeys,
  getInitialCollapsedSummaryKeys,
} from './commit-diff-collapse';
import { CommitFileCard } from './commit-file-card';
import { CommitFileTree } from './commit-file-tree';
import { buildCompactedCommitFileTree, type CommitFileTreeEntry } from './commit-file-tree-model';

const LARGE_EXPAND_ALL_NOTICE_THRESHOLD = 30;
const NARROW_CONTAINER_BREAKPOINT_PX = 720;
const SKELETON_ROWS = [0, 1, 2, 3];

export interface GitCommitDetailPaneProps {
  projectId: string;
  worktreeId: string;
  onOpenFile: (file: GitOpenFile) => void;
  commitOid: string;
  commitInfo?: GitCommit;
  onClose: () => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

export function GitCommitDetailPane({
  projectId,
  worktreeId,
  onOpenFile,
  commitOid,
  commitInfo,
  onClose,
  showToast,
}: GitCommitDetailPaneProps) {
  const { t, locale } = useUiTranslation('git');
  const summaryQuery = useGitCommitFiles(projectId, commitOid);
  const [selectedState, setSelectedState] = useState<{ oid: string; key: string | null }>({
    oid: commitOid,
    key: null,
  });
  const [collapseOverride, setCollapseOverride] = useState<{
    oid: string;
    map: Map<string, boolean>;
  }>({ oid: commitOid, map: new Map() });
  const [viewedState, setViewedState] = useState<CommitViewedState>(() => ({
    oid: commitOid,
    viewed: new Set<string>(),
  }));
  const [readingMode, setReadingMode] = useState<CommitDetailReadingMode>(() =>
    readCommitDetailReadingMode(),
  );
  const [filterState, setFilterState] = useState<{ oid: string; query: string }>({
    oid: commitOid,
    query: '',
  });
  const [treeToggleState, setTreeToggleState] = useState<{ oid: string; open: boolean } | null>(
    null,
  );
  const [isNarrow, setIsNarrow] = useState(false);
  const [copied, setCopied] = useState(false);
  const [split, setSplit] = useState(false);

  const paneRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const copyTimerRef = useRef<number | null>(null);

  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const commitDate = commitInfo?.date;
  const formattedDate = useMemo(() => {
    if (!commitDate) return '';
    const parsed = new Date(commitDate);
    if (Number.isNaN(parsed.getTime())) return commitDate;
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(parsed);
  }, [commitDate, locale]);

  const files = useMemo(() => summaryQuery.data?.files ?? [], [summaryQuery.data]);
  const totalAdded = summaryQuery.data?.totalAdded ?? 0;
  const totalRemoved = summaryQuery.data?.totalRemoved ?? 0;

  const filterQuery = filterState.oid === commitOid ? filterState.query : '';
  const activeOverrides = collapseOverride.oid === commitOid ? collapseOverride.map : null;
  const viewedKeys = useMemo(
    () => (viewedState.oid === commitOid ? viewedState.viewed : new Set<string>()),
    [commitOid, viewedState],
  );

  const treeModel = useMemo(
    () => buildCompactedCommitFileTree(files, filterQuery),
    [files, filterQuery],
  );

  const orderedFiles = treeModel.orderedFiles;
  const firstOrderedKey = orderedFiles[0]?.key ?? null;
  const rawSelectedKey = selectedState.oid === commitOid ? selectedState.key : null;
  const activeFileKey = useMemo(() => {
    if (rawSelectedKey && orderedFiles.some((item) => item.key === rawSelectedKey)) {
      return rawSelectedKey;
    }
    return firstOrderedKey;
  }, [firstOrderedKey, orderedFiles, rawSelectedKey]);

  const isTreeOpen = useMemo(() => {
    if (treeToggleState && treeToggleState.oid === commitOid) {
      return treeToggleState.open;
    }
    if (files.length <= 1 || isNarrow) return false;
    return true;
  }, [commitOid, files.length, isNarrow, treeToggleState]);

  const defaultCollapsed = useMemo(() => getInitialCollapsedSummaryKeys(files), [files]);

  const isKeyCollapsed = useCallback(
    (key: string) => {
      if (activeOverrides?.has(key)) return Boolean(activeOverrides.get(key));
      return defaultCollapsed.has(key);
    },
    [activeOverrides, defaultCollapsed],
  );

  useEffect(() => {
    const node = paneRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === 'number' && width > 0) {
        setIsNarrow(width < NARROW_CONTAINER_BREAKPOINT_PX);
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyHash = useCallback(() => {
    void navigator.clipboard
      .writeText(commitOid)
      .then(() => {
        setCopied(true);
        showToast?.(t('diff.hashCopied'), 'success');
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null;
          setCopied(false);
        }, 2000);
      })
      .catch(() => {});
  }, [commitOid, showToast, t]);

  const handleChangeReadingMode = useCallback((mode: CommitDetailReadingMode) => {
    setReadingMode(mode);
    writeCommitDetailReadingMode(mode);
  }, []);

  const handleToggleTree = useCallback(() => {
    setTreeToggleState((prev) => {
      const currentOpen =
        prev && prev.oid === commitOid ? prev.open : files.length > 1 && !isNarrow;
      return { oid: commitOid, open: !currentOpen };
    });
  }, [commitOid, files.length, isNarrow]);

  const setKeyCollapsed = useCallback(
    (key: string, collapsed: boolean) => {
      setCollapseOverride((prev) => {
        const nextMap = prev.oid === commitOid ? new Map(prev.map) : new Map<string, boolean>();
        nextMap.set(key, collapsed);
        return { oid: commitOid, map: nextMap };
      });
    },
    [commitOid],
  );

  const toggleCollapse = useCallback(
    (key: string) => {
      setCollapseOverride((prev) => {
        const nextMap = prev.oid === commitOid ? new Map(prev.map) : new Map<string, boolean>();
        const currentlyCollapsed = nextMap.has(key)
          ? Boolean(nextMap.get(key))
          : defaultCollapsed.has(key);
        nextMap.set(key, !currentlyCollapsed);
        return { oid: commitOid, map: nextMap };
      });
    },
    [commitOid, defaultCollapsed],
  );

  const handleSelectFile = useCallback(
    (entry: CommitFileTreeEntry) => {
      setSelectedState({ oid: commitOid, key: entry.key });
      setKeyCollapsed(entry.key, false);
      if (readingMode === 'stream') {
        const target = cardRefs.current.get(entry.key);
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (isNarrow) {
        setTreeToggleState({ oid: commitOid, open: false });
      }
    },
    [commitOid, isNarrow, readingMode, setKeyCollapsed],
  );

  const handleToggleViewed = useCallback(
    (key: string) => {
      const nextViewed = toggleCommitFileViewed(viewedState, commitOid, key);
      const nowViewed = nextViewed.viewed.has(key);
      setViewedState(nextViewed);
      if (nowViewed && readingMode === 'stream') {
        setKeyCollapsed(key, true);
      }
    },
    [commitOid, readingMode, setKeyCollapsed, viewedState],
  );

  const handleExpandAll = useCallback(() => {
    const nextMap = new Map<string, boolean>();
    files.forEach((file, index) => {
      nextMap.set(commitFileKey(file, index), false);
    });
    setCollapseOverride({ oid: commitOid, map: nextMap });
    if (files.length > LARGE_EXPAND_ALL_NOTICE_THRESHOLD) {
      showToast?.(t('diff.expandAllLargeNotice', { count: files.length }), 'success');
    }
  }, [commitOid, files, showToast, t]);

  const handleCollapseAll = useCallback(() => {
    const nextMap = new Map<string, boolean>();
    for (const key of getAllCollapsedSummaryKeys(files)) {
      nextMap.set(key, true);
    }
    setCollapseOverride({ oid: commitOid, map: nextMap });
  }, [commitOid, files]);

  useEffect(() => {
    const node = paneRef.current;
    if (!node) return;
    const target = node.closest<HTMLElement>('.git-history-detail-pane') ?? node;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !isImeComposingKeyEvent(event)) {
        if (event.target === filterInputRef.current) return;
        event.stopPropagation();
        onClose();
        return;
      }

      if (shouldIgnoreLocalShortcut(event)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === '/') {
        if (files.length === 0) return;
        event.preventDefault();
        setTreeToggleState({ oid: commitOid, open: true });
        window.requestAnimationFrame(() => {
          filterInputRef.current?.focus();
        });
        return;
      }

      if (event.key === '[') {
        if (files.length === 0) return;
        event.preventDefault();
        handleToggleTree();
        return;
      }

      const lowerKey = event.key.toLowerCase();
      if (lowerKey === 'j' || lowerKey === 'k') {
        if (orderedFiles.length === 0) return;
        event.preventDefault();
        const currentIndex = orderedFiles.findIndex((item) => item.key === activeFileKey);
        const delta = lowerKey === 'j' ? 1 : -1;
        const nextIndex =
          currentIndex < 0
            ? delta === 1
              ? 0
              : orderedFiles.length - 1
            : (currentIndex + delta + orderedFiles.length) % orderedFiles.length;
        const nextEntry = orderedFiles[nextIndex];
        if (nextEntry) handleSelectFile(nextEntry);
        return;
      }

      if (lowerKey === 'v' && activeFileKey) {
        event.preventDefault();
        handleToggleViewed(activeFileKey);
      }
    };
    target.addEventListener('keydown', onKeyDown);
    return () => target.removeEventListener('keydown', onKeyDown);
  }, [
    activeFileKey,
    commitOid,
    files.length,
    handleSelectFile,
    handleToggleTree,
    handleToggleViewed,
    onClose,
    orderedFiles,
  ]);

  const indexedFiles = useMemo(
    () => files.map((file, index) => ({ file, key: commitFileKey(file, index) })),
    [files],
  );

  const displayedFiles = useMemo(() => {
    if (readingMode === 'single' && activeFileKey) {
      const matched = indexedFiles.filter((item) => item.key === activeFileKey);
      return matched.length > 0 ? matched : indexedFiles.slice(0, 1);
    }
    return indexedFiles;
  }, [activeFileKey, indexedFiles, readingMode]);

  const viewedCount = useMemo(
    () => indexedFiles.filter((item) => viewedKeys.has(item.key)).length,
    [indexedFiles, viewedKeys],
  );
  const viewedPercent = files.length > 0 ? Math.round((viewedCount / files.length) * 100) : 0;

  const hasExpandedFiles = useMemo(
    () => files.some((file, index) => !isKeyCollapsed(commitFileKey(file, index))),
    [files, isKeyCollapsed],
  );

  const hasCollapsedFiles = useMemo(
    () => files.some((file, index) => isKeyCollapsed(commitFileKey(file, index))),
    [files, isKeyCollapsed],
  );

  const showTree = files.length > 0 && isTreeOpen;

  return (
    <div ref={paneRef} className="flex flex-col h-full min-h-0 bg-card overflow-hidden">
      {/* 1. 顶部提交主题与元信息轨 */}
      <div className="git-commit-detail-header">
        <div className="git-commit-detail-top-row">
          <h2 className="git-commit-subject m-0" title={commitInfo?.subject ?? commitOid}>
            {commitInfo?.subject ?? commitOid.slice(0, 10)}
          </h2>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={onClose}
            aria-label={t('diff.closeDetail')}
            title={t('diff.closeDetail')}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="git-commit-detail-meta">
          <div className="git-commit-meta-identity">
            <button
              type="button"
              className="git-commit-detail-hash-btn"
              onClick={handleCopyHash}
              aria-label={t('diff.copyHash')}
              title={`${t('diff.copyHash')} (${commitOid})`}
            >
              <code>{commitOid.slice(0, 10)}</code>
              {copied ? (
                <Check className="w-3 h-3 text-primary" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
              )}
            </button>

            {commitInfo?.author && <span className="truncate">{commitInfo.author}</span>}
            {formattedDate && (
              <>
                <span className="git-commit-meta-sep" aria-hidden="true">
                  ·
                </span>
                <span className="whitespace-nowrap">{formattedDate}</span>
              </>
            )}
          </div>

          {Boolean(summaryQuery.data) && (
            <div className="git-commit-meta-stats">
              <span>{t('diff.filesCount', { count: files.length })}</span>
              {totalAdded > 0 && (
                <span className="git-diff-added font-mono">+{format.format(totalAdded)}</span>
              )}
              {totalRemoved > 0 && (
                <span className="git-diff-removed font-mono">−{format.format(totalRemoved)}</span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 2. 文件树开关、双阅读模式、已审进度与视图操作栏 */}
      {files.length > 0 && (
        <div className="git-commit-file-bar">
          <div className="git-commit-detail-toolbar-left">
            <Button
              type="button"
              variant={showTree ? 'secondary' : 'ghost'}
              size="icon-xs"
              aria-pressed={showTree}
              aria-label={t('diff.toggleFileTree')}
              title={t('diff.toggleFileTree')}
              onClick={handleToggleTree}
            >
              <PanelLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>

            {files.length > 1 && (
              <div
                className="git-commit-detail-mode-group"
                role="radiogroup"
                aria-label={t('diff.readingModeLabel')}
                onKeyDown={(event) => {
                  if (
                    event.key !== 'ArrowLeft' &&
                    event.key !== 'ArrowRight' &&
                    event.key !== 'ArrowUp' &&
                    event.key !== 'ArrowDown'
                  ) {
                    return;
                  }
                  event.preventDefault();
                  const nextMode: CommitDetailReadingMode =
                    readingMode === 'single' ? 'stream' : 'single';
                  handleChangeReadingMode(nextMode);
                  const radios =
                    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
                  radios[nextMode === 'single' ? 0 : 1]?.focus();
                }}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={readingMode === 'single'}
                  tabIndex={readingMode === 'single' ? 0 : -1}
                  className="git-commit-detail-mode-btn"
                  onClick={() => handleChangeReadingMode('single')}
                >
                  {t('diff.readingModeSingle')}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={readingMode === 'stream'}
                  tabIndex={readingMode === 'stream' ? 0 : -1}
                  className="git-commit-detail-mode-btn"
                  onClick={() => handleChangeReadingMode('stream')}
                >
                  {t('diff.readingModeStream')}
                </button>
              </div>
            )}

            <div className="git-commit-viewed-progress">
              <span className="git-commit-viewed-track" aria-hidden="true">
                <span className="git-commit-viewed-fill" style={{ width: `${viewedPercent}%` }} />
              </span>
              <span>{t('diff.viewedProgress', { viewed: viewedCount, total: files.length })}</span>
            </div>
          </div>

          <div className="git-file-actions ms-auto">
            {displayedFiles.some(({ file }) => !file.binary) && (
              <GitDiffLayoutButton split={split} onToggle={() => setSplit(!split)} />
            )}
            {readingMode === 'stream' && files.length > 1 && (
              <>
                {displayedFiles.some(({ file }) => !file.binary) && (
                  <span className="git-commit-toolbar-divider" aria-hidden="true" />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('diff.expandAll')}
                  title={t('diff.expandAll')}
                  disabled={!hasCollapsedFiles}
                  onClick={handleExpandAll}
                >
                  <ChevronsDown aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('diff.collapseAll')}
                  title={t('diff.collapseAll')}
                  disabled={!hasExpandedFiles}
                  onClick={handleCollapseAll}
                >
                  <ChevronsUp aria-hidden="true" />
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {/* 3. 双栏主体：左侧可折叠文件树 + 右侧差异滚动区 */}
      <div className="git-commit-detail-body" data-narrow={isNarrow ? 'true' : undefined}>
        {showTree && (
          <CommitFileTree
            key={commitOid}
            roots={treeModel.roots}
            totalFiles={files.length}
            totalMatched={treeModel.totalMatched}
            filterQuery={filterQuery}
            onFilterChange={(query) => setFilterState({ oid: commitOid, query })}
            filterInputRef={filterInputRef}
            activeFileKey={activeFileKey}
            viewedKeys={viewedKeys}
            onSelectFile={handleSelectFile}
          />
        )}

        <div className="git-commit-detail-diff-pane">
          {summaryQuery.isLoading ? (
            <div
              className="git-commit-files-list flex-1 min-h-0 overflow-hidden animate-pulse motion-reduce:animate-none"
              role="status"
              aria-busy="true"
              aria-label={t('board.loading')}
            >
              {SKELETON_ROWS.map((row) => (
                <div key={row} className="git-commit-file-card">
                  <div className="git-commit-file-card-head">
                    <div className="git-commit-skeleton-line w-4 h-4 rounded-sm" />
                    <div className="git-commit-skeleton-line flex-1 max-w-xs" />
                    <div className="git-commit-skeleton-line w-14 ms-auto" />
                  </div>
                </div>
              ))}
            </div>
          ) : summaryQuery.error ? (
            <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 p-8 text-center text-xs text-destructive">
              <p className="m-0 max-w-md">
                {summaryQuery.error instanceof Error
                  ? summaryQuery.error.message
                  : String(summaryQuery.error)}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void summaryQuery.refetch()}
              >
                {t('board.retry')}
              </Button>
            </div>
          ) : displayedFiles.length === 0 ? (
            <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 p-8 text-center text-xs text-muted-foreground">
              <FileDiff className="w-6 h-6 opacity-45" aria-hidden="true" />
              <p className="m-0">{t('diff.empty')}</p>
            </div>
          ) : (
            <div
              ref={scrollContainerRef}
              className="git-diff-code"
              role="region"
              aria-label={t('diff.preview')}
              tabIndex={0}
            >
              <div className="git-commit-files-list">
                {displayedFiles.map(({ file, key }) => {
                  const isSingle = readingMode === 'single' || displayedFiles.length === 1;
                  const isCollapsed = !isSingle && isKeyCollapsed(key);
                  return (
                    <CommitFileCard
                      key={`${commitOid}:${key}`}
                      projectId={projectId}
                      worktreeId={worktreeId}
                      commitOid={commitOid}
                      summary={file}
                      split={split}
                      collapsible={!isSingle}
                      isCollapsed={isCollapsed}
                      onToggleCollapse={() => toggleCollapse(key)}
                      onOpenFile={onOpenFile}
                      scrollRootRef={scrollContainerRef}
                      cardRef={(node) => {
                        if (node) cardRefs.current.set(key, node);
                        else cardRefs.current.delete(key);
                      }}
                      isActive={readingMode === 'stream' && key === activeFileKey}
                      isViewed={viewedKeys.has(key)}
                      onToggleViewed={() => handleToggleViewed(key)}
                      showToast={showToast}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
