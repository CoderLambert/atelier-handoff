/**
 * @file 编排提交文件摘要、全宽审查与分支对比。
 * @implementation 普通提交只查询摘要与已审状态，进入审查才挂载按需加载的文件差异。复用文件树、双阅读模式与快捷键，分支对比独立保留 Monaco。
 * @updated 2027-01-01T00:51:00+08:00
 */
import { ArrowUpRight, FileDiff } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useCallback, useMemo, useRef, useState } from 'react';
import { usePanelActionHandlers } from '@/panel-sdk/panel-action-runtime';
import { useUiTranslation } from '@/i18n';
import { useGitCommitFiles } from '@/use-query/git/use-git-commit-files';
import { useGitCompareCommits } from '@/use-query/git/use-git-compare-commits';
import { useGitCompareSummary } from '@/use-query/git/use-git-compare-summary';
import { useClearGitCommitReviews } from '@/use-query/git/use-clear-git-commit-reviews';
import { useGitCommitReviews } from '@/use-query/git/use-git-commit-reviews';
import { useToggleGitCommitReview } from '@/use-query/git/use-toggle-git-commit-review';
import type { GitCommit } from '@shared/git/git-workbench';
import type { GitOpenFile } from '../open-file';
import { CommitFileRows, CommitFileTotals } from './commit-detail/file-rows';
import { useFileCollapse } from './commit-detail/file-collapse';
import { useReviewNavigation } from './commit-detail/review-navigation';
import './commit-detail/detail.css';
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
import { commitFileKey } from './commit-diff-collapse';
import { CommitDetailFilesList } from './commit-detail-files-list';
import { CommitFileTree } from './commit-file-tree';
import { buildCompactedCommitFileTree, type CommitFileTreeEntry } from './commit-file-tree-model';
import { useCommitDetailShortcuts } from './use-commit-detail-shortcuts';
import {
  useCompareAiReviewState,
  useCompareViewedState,
  usePaneIsNarrow,
} from './use-compare-viewed-state';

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
  onAskCommit?: (stats: { fileCount: number; additions: number; deletions: number }) => void;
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
  onAskCommit,
  showToast,
}: GitCommitDetailPaneProps) {
  const { t, locale } = useUiTranslation('git');
  const isCompare = Boolean(compare);
  const isSummary = !isCompare && !isFullscreen;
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
  const [split, setSplit] = useState(false);

  const paneRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const { openReview, rememberScroll } = useReviewNavigation(
    isSummary,
    paneRef,
    scrollContainerRef,
    cardRefs,
    onToggleFullscreen,
  );
  const exitReview = () => {
    rememberScroll();
    (onExitFullscreen ?? onToggleFullscreen ?? onClose)();
  };
  const isNarrow = usePaneIsNarrow(paneRef, NARROW_CONTAINER_BREAKPOINT_PX);

  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);

  const files = useMemo(() => summaryQuery.data?.files ?? [], [summaryQuery.data]);
  const totalAdded = summaryQuery.data?.totalAdded ?? 0;
  const totalRemoved = summaryQuery.data?.totalRemoved ?? 0;
  const filterQuery = !isSummary && filterState.oid === scopeKey ? filterState.query : '';
  const canAskCommit = !isCompare && Boolean(commitOid && onAskCommit && summaryQuery.data);
  const { run } = usePanelActionHandlers('atelier.git', {
    projectId,
    ready: canAskCommit,
    handlers: {
      'ask-commit': () => {
        if (canAskCommit)
          onAskCommit?.({
            fileCount: files.length,
            additions: totalAdded,
            deletions: totalRemoved,
          });
      },
    },
  });
  const {
    isKeyCollapsed,
    setKeyCollapsed,
    toggleCollapse,
    handleExpandAll,
    handleCollapseAll,
    hasExpandedFiles,
    hasCollapsedFiles,
  } = useFileCollapse(files, scopeKey, showToast);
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
    return !isNarrow && (!isCompare || files.length > 1);
  }, [scopeKey, files.length, isCompare, isNarrow, treeToggleState]);

  const handleChangeReadingMode = useCallback((mode: CommitDetailReadingMode) => {
    setReadingMode(mode);
    writeCommitDetailReadingMode(mode);
  }, []);

  const handleToggleIgnoreWhitespace = useCallback(() => {
    const next = !ignoreWhitespace;
    setIgnoreWhitespace(next);
    writeCommitDetailIgnoreWhitespace(next);
  }, [ignoreWhitespace]);

  const handleToggleSplit = useCallback(() => setSplit((prev) => !prev), []);

  const handleToggleTree = () => {
    setTreeToggleState({ oid: scopeKey, open: isSummary || !isTreeOpen });
    if (isSummary) openReview();
  };

  const handleSelectFile = (entry: CommitFileTreeEntry) => {
    setSelectedState({ oid: scopeKey, key: entry.key });
    setKeyCollapsed(entry.key, false);
    if (isSummary) {
      setFilterState({ oid: scopeKey, query: '' });
      openReview(entry.key);
      return;
    }
    if (readingMode === 'stream') {
      const target = cardRefs.current.get(entry.key);
      target?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      });
    } else if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
    if (isNarrow) {
      setTreeToggleState({ oid: scopeKey, open: false });
      scrollContainerRef.current?.focus({ preventScroll: true });
    }
  };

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

  const handleOpenTree = () => {
    setTreeToggleState({ oid: scopeKey, open: true });
    if (isSummary) openReview();
  };

  useCommitDetailShortcuts({
    paneRef,
    filterInputRef,
    fileCount: files.length,
    orderedFiles,
    activeFileKey: isSummary ? rawSelectedKey : activeFileKey,
    isFullscreen,
    onClose,
    onExitFullscreen: isCompare ? onExitFullscreen : exitReview,
    onToggleFullscreen: isCompare ? onToggleFullscreen : isSummary ? openReview : exitReview,
    onOpenTree: handleOpenTree,
    onToggleTree: handleToggleTree,
    onSelectFile: handleSelectFile,
    onToggleViewed: handleToggleViewed,
    onToggleIgnoreWhitespace: () => {
      handleToggleIgnoreWhitespace();
      if (isSummary) openReview();
    },
    onToggleSplit: () => {
      handleToggleSplit();
      if (isSummary) openReview();
    },
  });

  const isFiltering = filterQuery.trim().length > 0;
  const isEmptyFilter = isFiltering && orderedFiles.length === 0;

  const displayedFiles =
    readingMode === 'single'
      ? orderedFiles.filter((item) => item.key === activeFileKey)
      : orderedFiles;

  const viewedCount = viewedKeys.size;
  const viewedPercent = files.length > 0 ? Math.round((viewedCount / files.length) * 100) : 0;

  const showTree =
    !isSummary && (!isCompare || compareTab === 'files') && files.length > 0 && isTreeOpen;
  const activeCompareFile =
    isCompare && readingMode === 'single' ? displayedFiles[0]?.file : undefined;
  const compareAhead = compareSummaryQuery.data?.ahead ?? 0;
  const compareBehind = compareSummaryQuery.data?.behind ?? 0;
  const compareCommits = compareCommitsQuery.data?.items ?? [];

  const activeIndex = orderedFiles.findIndex((entry) => entry.key === activeFileKey);
  const totals = summaryQuery.data && (
    <CommitFileTotals count={files.length} added={totalAdded} removed={totalRemoved} />
  );
  const openFullDiff = files.length
    ? () => {
        setFilterState({ oid: scopeKey, query: '' });
        openReview();
      }
    : undefined;

  return (
    <div
      ref={paneRef}
      className="git-commit-pane"
      tabIndex={-1}
      data-mode={isSummary ? 'summary' : isCompare ? 'compare' : 'review'}
    >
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
          isFullscreen={isFullscreen}
          onOpenReview={openFullDiff}
          onBack={exitReview}
          onAskCommit={canAskCommit ? () => run('ask-commit') : undefined}
          showToast={showToast}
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

      {isSummary && totals}
      {!isSummary && (!isCompare || compareTab === 'files') && files.length > 0 && (
        <CommitDetailToolbar
          navigation={
            isCompare
              ? undefined
              : {
                  index: activeIndex,
                  count: orderedFiles.length,
                  move: (delta) => {
                    const entry =
                      orderedFiles[
                        (activeIndex + delta + orderedFiles.length) % orderedFiles.length
                      ];
                    if (entry) handleSelectFile(entry);
                  },
                }
          }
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
              files={isCompare ? undefined : orderedFiles}
              totals={isCompare ? undefined : totals}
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
            ) : isSummary ? (
              <>
                <CommitFileRows
                  entries={orderedFiles}
                  activeFileKey={rawSelectedKey}
                  viewedKeys={viewedKeys}
                  onSelectFile={handleSelectFile}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="git-commit-open-review"
                  data-review-entry="full"
                  onClick={openFullDiff}
                >
                  <FileDiff data-icon="inline-start" aria-hidden="true" />
                  {t('history.openFullDiff')}
                  <ArrowUpRight data-icon="inline-end" className="ms-auto" aria-hidden="true" />
                </Button>
              </>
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
