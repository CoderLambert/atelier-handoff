/**
 * @file 展示选中提交或分支对比（baseRef...headRef）的差异详情、压缩文件树与审阅进度。
 * @implementation 采用双栏布局（左侧可折叠压缩文件树 + 右侧按需懒加载 Diff），支持 Commit 与 Compare 双数据源、单文件 Monaco <CodeDiffEditor /> / 全文件流式双阅读模式、持久化 ignoreWhitespace 与统一快捷键（/、[、J/K、V、W、S、F、Esc）。
 * @updated 2026-12-29T21:50:00-06:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUiTranslation } from '@/i18n';
import { useGitCommitFiles } from '@/use-query/git/use-git-commit-files';
import { useGitCompareCommits } from '@/use-query/git/use-git-compare-commits';
import { useGitCompareSummary } from '@/use-query/git/use-git-compare-summary';
import { useClearGitCommitReviews } from '@/use-query/git/use-clear-git-commit-reviews';
import { useGitCommitReviews } from '@/use-query/git/use-git-commit-reviews';
import { useToggleGitCommitReview } from '@/use-query/git/use-toggle-git-commit-review';
import type { GitCommit } from '@shared/git/git-workbench';
import type { GitOpenFile } from '../open-file';
import { CommitDetailHeader } from './commit-detail-header';
import {
  readCommitDetailIgnoreWhitespace,
  readCommitDetailReadingMode,
  writeCommitDetailIgnoreWhitespace,
  writeCommitDetailReadingMode,
  type CommitDetailReadingMode,
} from './commit-detail-preferences';
import { CommitDetailToolbar } from './commit-detail-toolbar';
import {
  CompareAiReviewSection,
  CompareCommitsList,
  CompareHeader,
  CompareSingleFileView,
  CompareStreamFallback,
  DetailDiffEmpty,
  DetailDiffError,
  DetailDiffSkeleton,
  type CompareSubTab,
} from './compare-header';
import {
  commitFileKey,
  getAllCollapsedSummaryKeys,
  getInitialCollapsedSummaryKeys,
} from './commit-diff-collapse';
import { CommitDetailFilesList } from './commit-detail-files-list';
import { CommitFileTree } from './commit-file-tree';
import { buildCompactedCommitFileTree, type CommitFileTreeEntry } from './commit-file-tree-model';
import { useCommitDetailShortcuts } from './use-commit-detail-shortcuts';
import {
  useCompareAiReviewState,
  useCompareViewedState,
  formatCommitDate,
  usePaneIsNarrow,
} from './use-compare-viewed-state';

const LARGE_EXPAND_ALL_NOTICE_THRESHOLD = 30;
const NARROW_CONTAINER_BREAKPOINT_PX = 720;

export interface GitCommitDetailCompareTarget {
  readonly baseRef: string;
  readonly headRef: string;
}

export interface GitCommitDetailPaneProps {
  projectId: string;
  worktreeId: string;
  onOpenFile: (file: GitOpenFile) => void;
  commitOid: string;
  commitInfo?: GitCommit;
  compare?: GitCommitDetailCompareTarget;
  onSwapCompare?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onExitFullscreen?: () => void;
  onClose: () => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

export function GitCommitDetailPane({
  projectId,
  worktreeId,
  onOpenFile,
  commitOid,
  commitInfo,
  compare,
  onSwapCompare,
  isFullscreen = false,
  onToggleFullscreen,
  onExitFullscreen,
  onClose,
  showToast,
}: GitCommitDetailPaneProps) {
  const { t, locale } = useUiTranslation('git');
  const isCompare = Boolean(compare);
  const scopeKey = compare ? `compare:${compare.baseRef}...${compare.headRef}` : commitOid;
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(readCommitDetailIgnoreWhitespace);
  const [compareTab, setCompareTab] = useState<CompareSubTab>('files');
  const baseRef = compare?.baseRef ?? '';
  const headRef = compare?.headRef ?? '';
  const commitSummaryQuery = useGitCommitFiles(projectId, isCompare ? undefined : commitOid);
  const compareSummaryQuery = useGitCompareSummary(
    projectId,
    worktreeId,
    baseRef,
    headRef,
    ignoreWhitespace,
    isCompare,
  );
  const compareCommitsQuery = useGitCompareCommits(
    projectId,
    worktreeId,
    baseRef,
    headRef,
    isCompare,
  );
  const aiReview = useCompareAiReviewState(projectId, worktreeId, baseRef, headRef);
  const summaryQuery = isCompare ? compareSummaryQuery : commitSummaryQuery;
  const reviewOid = isCompare ? undefined : commitOid;
  const commitReviews = useGitCommitReviews(projectId, reviewOid);
  const compareViewed = useCompareViewedState(projectId, baseRef, headRef, isCompare);
  const activeViewedPaths = isCompare ? compareViewed.viewedPaths : commitReviews.viewedPaths;
  const toggleCommitReview = useToggleGitCommitReview(projectId, reviewOid);
  const clearCommitReviews = useClearGitCommitReviews(projectId, reviewOid);
  const [selectedState, setSelectedState] = useState<{ oid: string; key: string | null }>({
    oid: scopeKey,
    key: null,
  });
  const [collapseOverride, setCollapseOverride] = useState<{
    oid: string;
    map: Map<string, boolean>;
  }>({ oid: scopeKey, map: new Map() });
  const [readingMode, setReadingMode] = useState<CommitDetailReadingMode>(
    readCommitDetailReadingMode,
  );
  const [filterState, setFilterState] = useState<{ oid: string; query: string }>({
    oid: scopeKey,
    query: '',
  });
  const [treeToggleState, setTreeToggleState] = useState<{ oid: string; open: boolean } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [split, setSplit] = useState(false);

  const paneRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const copyTimerRef = useRef<number | null>(null);
  const isNarrow = usePaneIsNarrow(paneRef, NARROW_CONTAINER_BREAKPOINT_PX);

  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const formattedDate = formatCommitDate(commitInfo?.date, locale);

  const files = useMemo(() => summaryQuery.data?.files ?? [], [summaryQuery.data]);
  const totalAdded = summaryQuery.data?.totalAdded ?? 0;
  const totalRemoved = summaryQuery.data?.totalRemoved ?? 0;
  const filterQuery = filterState.oid === scopeKey ? filterState.query : '';
  const activeOverrides = collapseOverride.oid === scopeKey ? collapseOverride.map : null;
  const indexedFiles = useMemo(
    () => files.map((file, index) => ({ file, key: commitFileKey(file, index) })),
    [files],
  );
  const viewedKeys = useMemo(() => {
    const next = new Set<string>();
    for (const { file, key } of indexedFiles) {
      if (file.path && activeViewedPaths.has(file.path)) next.add(key);
    }
    return next;
  }, [activeViewedPaths, indexedFiles]);

  const treeModel = useMemo(
    () => buildCompactedCommitFileTree(files, filterQuery),
    [files, filterQuery],
  );

  const orderedFiles = treeModel.orderedFiles;
  const firstOrderedKey = orderedFiles[0]?.key ?? null;
  const rawSelectedKey = selectedState.oid === scopeKey ? selectedState.key : null;
  const activeFileKey = useMemo(() => {
    if (rawSelectedKey && orderedFiles.some((item) => item.key === rawSelectedKey)) {
      return rawSelectedKey;
    }
    return firstOrderedKey;
  }, [firstOrderedKey, orderedFiles, rawSelectedKey]);

  const isTreeOpen = useMemo(() => {
    if (treeToggleState && treeToggleState.oid === scopeKey) {
      return treeToggleState.open;
    }
    if (files.length <= 1 || isNarrow) return false;
    return true;
  }, [scopeKey, files.length, isNarrow, treeToggleState]);

  const defaultCollapsed = useMemo(() => getInitialCollapsedSummaryKeys(files), [files]);

  const isKeyCollapsed = useCallback(
    (key: string) => {
      if (activeOverrides?.has(key)) return Boolean(activeOverrides.get(key));
      return defaultCollapsed.has(key);
    },
    [activeOverrides, defaultCollapsed],
  );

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

  const handleToggleIgnoreWhitespace = useCallback(() => {
    setIgnoreWhitespace((prev) => {
      const next = !prev;
      writeCommitDetailIgnoreWhitespace(next);
      return next;
    });
  }, []);

  const handleToggleSplit = useCallback(() => setSplit((prev) => !prev), []);

  const handleToggleTree = useCallback(() => {
    setTreeToggleState((prev) => {
      const currentOpen = prev && prev.oid === scopeKey ? prev.open : files.length > 1 && !isNarrow;
      return { oid: scopeKey, open: !currentOpen };
    });
  }, [scopeKey, files.length, isNarrow]);

  const setKeyCollapsed = useCallback(
    (key: string, collapsed: boolean) => {
      setCollapseOverride((prev) => {
        const nextMap = prev.oid === scopeKey ? new Map(prev.map) : new Map<string, boolean>();
        nextMap.set(key, collapsed);
        return { oid: scopeKey, map: nextMap };
      });
    },
    [scopeKey],
  );

  const toggleCollapse = useCallback(
    (key: string) => {
      setCollapseOverride((prev) => {
        const nextMap = prev.oid === scopeKey ? new Map(prev.map) : new Map<string, boolean>();
        const currentlyCollapsed = nextMap.has(key)
          ? Boolean(nextMap.get(key))
          : defaultCollapsed.has(key);
        nextMap.set(key, !currentlyCollapsed);
        return { oid: scopeKey, map: nextMap };
      });
    },
    [scopeKey, defaultCollapsed],
  );

  const handleSelectFile = useCallback(
    (entry: CommitFileTreeEntry) => {
      setSelectedState({ oid: scopeKey, key: entry.key });
      setKeyCollapsed(entry.key, false);
      if (readingMode === 'stream') {
        const target = cardRefs.current.get(entry.key);
        const prefersReducedMotion =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target?.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'start',
        });
      }
      if (isNarrow) {
        setTreeToggleState({ oid: scopeKey, open: false });
      }
    },
    [scopeKey, isNarrow, readingMode, setKeyCollapsed],
  );

  const keyToPath = useMemo(() => {
    const map = new Map<string, string>();
    for (const { file, key } of indexedFiles) {
      if (file.path) map.set(key, file.path);
    }
    return map;
  }, [indexedFiles]);

  const handleToggleViewed = useCallback(
    (key: string) => {
      const filePath = keyToPath.get(key);
      if (!filePath) return;
      const nowViewed = isCompare
        ? compareViewed.toggleViewed(filePath)
        : !commitReviews.viewedPaths.has(filePath);
      if (!isCompare) toggleCommitReview.mutate({ filePath, viewed: nowViewed });
      if (nowViewed && readingMode === 'stream') setKeyCollapsed(key, true);
    },
    [
      isCompare,
      compareViewed,
      commitReviews.viewedPaths,
      keyToPath,
      readingMode,
      setKeyCollapsed,
      toggleCommitReview,
    ],
  );

  const handleExpandAll = useCallback(() => {
    const nextMap = new Map<string, boolean>();
    files.forEach((file, index) => {
      nextMap.set(commitFileKey(file, index), false);
    });
    setCollapseOverride({ oid: scopeKey, map: nextMap });
    if (files.length > LARGE_EXPAND_ALL_NOTICE_THRESHOLD) {
      showToast?.(t('diff.expandAllLargeNotice', { count: files.length }), 'success');
    }
  }, [scopeKey, files, showToast, t]);

  const handleCollapseAll = useCallback(() => {
    const nextMap = new Map<string, boolean>();
    for (const key of getAllCollapsedSummaryKeys(files)) {
      nextMap.set(key, true);
    }
    setCollapseOverride({ oid: scopeKey, map: nextMap });
  }, [scopeKey, files]);

  const handleOpenTree = useCallback(() => {
    setTreeToggleState({ oid: scopeKey, open: true });
  }, [scopeKey]);

  useCommitDetailShortcuts({
    paneRef,
    filterInputRef,
    fileCount: files.length,
    orderedFiles,
    activeFileKey,
    isFullscreen,
    onClose,
    onExitFullscreen,
    onToggleFullscreen,
    onOpenTree: handleOpenTree,
    onToggleTree: handleToggleTree,
    onSelectFile: handleSelectFile,
    onToggleViewed: handleToggleViewed,
    onToggleIgnoreWhitespace: handleToggleIgnoreWhitespace,
    onToggleSplit: handleToggleSplit,
  });

  const isFiltering = filterQuery.trim().length > 0;
  const isEmptyFilter = isFiltering && orderedFiles.length === 0;

  const displayedFiles = useMemo(() => {
    if (isEmptyFilter) return [];
    if (readingMode === 'single' && activeFileKey) {
      const matched = indexedFiles.filter((item) => item.key === activeFileKey);
      return matched.length > 0 ? matched : [];
    }
    if (isFiltering) {
      const allowedKeys = new Set(orderedFiles.map((item) => item.key));
      return indexedFiles.filter((item) => allowedKeys.has(item.key));
    }
    return indexedFiles;
  }, [activeFileKey, indexedFiles, isEmptyFilter, isFiltering, orderedFiles, readingMode]);

  const viewedCount = useMemo(
    () => indexedFiles.filter((item) => viewedKeys.has(item.key)).length,
    [indexedFiles, viewedKeys],
  );
  const viewedPercent = files.length > 0 ? Math.round((viewedCount / files.length) * 100) : 0;

  const hasExpandedFiles = useMemo(
    () => files.some((f, i) => !isKeyCollapsed(commitFileKey(f, i))),
    [files, isKeyCollapsed],
  );
  const hasCollapsedFiles = useMemo(
    () => files.some((f, i) => isKeyCollapsed(commitFileKey(f, i))),
    [files, isKeyCollapsed],
  );

  const showTree = (!isCompare || compareTab === 'files') && files.length > 0 && isTreeOpen;
  const activeCompareFile =
    isCompare && readingMode === 'single' ? displayedFiles[0]?.file : undefined;
  const compareAhead = compareSummaryQuery.data?.ahead ?? 0;
  const compareBehind = compareSummaryQuery.data?.behind ?? 0;
  const compareCommits = compareCommitsQuery.data?.items ?? [];

  return (
    <div ref={paneRef} className="flex flex-col h-full min-h-0 bg-card overflow-hidden">
      {compare ? (
        <CompareHeader
          baseRef={compare.baseRef}
          headRef={compare.headRef}
          hasSummary={Boolean(compareSummaryQuery.data)}
          ahead={compareAhead}
          behind={compareBehind}
          fileCount={files.length}
          commitCount={compareSummaryQuery.data ? compareAhead : compareCommits.length}
          totalAdded={totalAdded}
          totalRemoved={totalRemoved}
          activeTab={compareTab}
          onChangeTab={setCompareTab}
          formatNumber={(value) => format.format(value)}
          onSwap={onSwapCompare}
          aiReviewOpen={aiReview.open}
          aiReviewLoading={aiReview.isPending}
          onToggleAiReview={aiReview.toggle}
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          onClose={onClose}
        />
      ) : (
        <CommitDetailHeader
          commitOid={commitOid}
          commitInfo={commitInfo}
          formattedDate={formattedDate}
          copied={copied}
          onCopyHash={handleCopyHash}
          hasSummary={Boolean(summaryQuery.data)}
          fileCount={files.length}
          totalAdded={totalAdded}
          totalRemoved={totalRemoved}
          formatNumber={(value) => format.format(value)}
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          onClose={onClose}
        />
      )}

      {compare && aiReview.open && (
        <CompareAiReviewSection
          data={aiReview.data}
          isPending={aiReview.isPending}
          error={aiReview.error}
          onRetry={aiReview.retry}
        />
      )}

      {(!isCompare || compareTab === 'files') && files.length > 0 && (
        <CommitDetailToolbar
          fileCount={files.length}
          showTree={showTree}
          onToggleTree={handleToggleTree}
          readingMode={readingMode}
          onChangeReadingMode={handleChangeReadingMode}
          viewedCount={viewedCount}
          viewedPercent={viewedPercent}
          onResetViewed={isCompare ? compareViewed.clearViewed : () => clearCommitReviews.mutate()}
          isResettingViewed={!isCompare && clearCommitReviews.isPending}
          hasTextDiff={displayedFiles.some(({ file }) => !file.binary)}
          split={split}
          onToggleSplit={handleToggleSplit}
          ignoreWhitespace={ignoreWhitespace}
          onToggleIgnoreWhitespace={handleToggleIgnoreWhitespace}
          hasCollapsedFiles={hasCollapsedFiles}
          hasExpandedFiles={hasExpandedFiles}
          onExpandAll={handleExpandAll}
          onCollapseAll={handleCollapseAll}
        />
      )}

      {isCompare && compareTab === 'commits' ? (
        <CompareCommitsList
          commits={compareCommits}
          isLoading={compareCommitsQuery.isLoading}
          error={compareCommitsQuery.error}
          onRetry={() => void compareCommitsQuery.refetch()}
        />
      ) : (
        <div className="git-commit-detail-body" data-narrow={isNarrow ? 'true' : undefined}>
          {showTree && (
            <CommitFileTree
              key={scopeKey}
              roots={treeModel.roots}
              totalFiles={files.length}
              totalMatched={treeModel.totalMatched}
              filterQuery={filterQuery}
              onFilterChange={(query) => setFilterState({ oid: scopeKey, query })}
              filterInputRef={filterInputRef}
              activeFileKey={activeFileKey}
              viewedKeys={viewedKeys}
              onSelectFile={handleSelectFile}
            />
          )}

          <div className="git-commit-detail-diff-pane">
            {summaryQuery.isLoading ? (
              <DetailDiffSkeleton />
            ) : summaryQuery.error ? (
              <DetailDiffError
                error={summaryQuery.error}
                onRetry={() => void summaryQuery.refetch()}
              />
            ) : displayedFiles.length === 0 ? (
              <DetailDiffEmpty
                isEmptyFilter={isEmptyFilter}
                onClearFilter={() => setFilterState({ oid: scopeKey, query: '' })}
              />
            ) : compare && activeCompareFile ? (
              <CompareSingleFileView
                projectId={projectId}
                worktreeId={worktreeId}
                baseRef={compare.baseRef}
                headRef={compare.headRef}
                file={activeCompareFile}
                split={split}
                ignoreWhitespace={ignoreWhitespace}
              />
            ) : compare ? (
              <CompareStreamFallback onSwitchToSingle={() => handleChangeReadingMode('single')} />
            ) : (
              <CommitDetailFilesList
                projectId={projectId}
                worktreeId={worktreeId}
                commitOid={commitOid}
                displayedFiles={displayedFiles}
                readingMode={readingMode}
                split={split}
                ignoreWhitespace={ignoreWhitespace}
                activeFileKey={activeFileKey}
                viewedKeys={viewedKeys}
                isKeyCollapsed={isKeyCollapsed}
                onToggleCollapse={toggleCollapse}
                onToggleViewed={handleToggleViewed}
                onOpenFile={onOpenFile}
                scrollContainerRef={scrollContainerRef}
                cardRefs={cardRefs}
                showToast={showToast}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
