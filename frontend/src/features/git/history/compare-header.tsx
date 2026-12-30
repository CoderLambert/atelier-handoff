/**
 * @file 渲染分支对比模式顶部摘要栏、Commits 子视图与单文件统一 Monaco Diff 视图。
 * @implementation 展示 baseRef...headRef、ahead/behind 计数、总增删行数、Files changed/Commits 子页签，并在单文件模式直连 <CodeDiffEditor /> 原语。
 * @updated 2026-12-29T21:50:00-06:00
 */
import { useMemo } from 'react';
import {
  ArrowLeftRight,
  FileDiff,
  GitCommitHorizontal,
  GitCompareArrows,
  Maximize2,
  Minimize2,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@components/ui/button';
import { CodeDiffEditor } from '@components/code/code-diff-editor';
import { useUiTranslation } from '@/i18n';
import { useGitCompareFilePair } from '@/use-query/git/use-git-compare-file-pair';
import type { CompareAiReviewResponse } from '@/use-query/git/use-git-compare-ai-review';
import type { GitCommit, GitCommitFileSummary } from '@shared/git/git-workbench';
import { ComparePreReviewPanel } from '../ai-review/compare-pre-review-panel';
import { AppTooltip } from '@components/ui/tooltip';

export type CompareSubTab = 'files' | 'commits';

export interface CompareHeaderProps {
  baseRef: string;
  headRef: string;
  hasSummary: boolean;
  ahead: number;
  behind: number;
  fileCount: number;
  commitCount: number;
  totalAdded: number;
  totalRemoved: number;
  activeTab: CompareSubTab;
  onChangeTab: (tab: CompareSubTab) => void;
  formatNumber: (value: number) => string;
  onSwap?: () => void;
  aiReviewOpen?: boolean;
  aiReviewLoading?: boolean;
  onToggleAiReview?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onClose: () => void;
}

export function CompareHeader({
  baseRef,
  headRef,
  hasSummary,
  ahead,
  behind,
  fileCount,
  commitCount,
  totalAdded,
  totalRemoved,
  activeTab,
  onChangeTab,
  formatNumber,
  onSwap,
  aiReviewOpen = false,
  aiReviewLoading = false,
  onToggleAiReview,
  isFullscreen = false,
  onToggleFullscreen,
  onClose,
}: CompareHeaderProps) {
  const { t } = useUiTranslation('git');

  return (
    <div className="git-compare-header">
      <div className="git-compare-header-top">
        <div className="git-compare-header-title">
          <GitCompareArrows className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <AppTooltip content={baseRef} side="top">
            <span className="git-compare-ref-pill">{baseRef}</span>
          </AppTooltip>
          {onSwap ? (
            <AppTooltip content={t('compare.swapRefs')} side="top">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                data-hint-weight="110"
                aria-label={t('compare.swapRefs')}

                onClick={onSwap}
              >
                <ArrowLeftRight className="size-3.5" aria-hidden="true" />
              </Button>
            </AppTooltip>
          ) : (
            <span className="text-xs text-muted-foreground" aria-hidden="true">
              ...
            </span>
          )}
          <AppTooltip content={headRef} side="top">
            <span className="git-compare-ref-pill">{headRef}</span>
          </AppTooltip>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onToggleAiReview && (
            <Button
              type="button"
              variant={aiReviewOpen ? 'secondary' : 'ghost'}
              size="xs"
              className="gap-1"
              data-hint-weight="110"
              aria-pressed={aiReviewOpen}
              disabled={aiReviewLoading}
              onClick={onToggleAiReview}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              <span>{t('aiReview.panelTitle')}</span>
            </Button>
          )}
          {onToggleFullscreen && (
            <AppTooltip
              content={t(isFullscreen ? 'diff.fullscreenExit' : 'diff.fullscreenEnter')}
              side="top"
            >
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t(isFullscreen ? 'diff.fullscreenExit' : 'diff.fullscreenEnter')}

                onClick={onToggleFullscreen}
              >
                {isFullscreen ? (
                  <Minimize2 className="size-3.5" aria-hidden="true" />
                ) : (
                  <Maximize2 className="size-3.5" aria-hidden="true" />
                )}
              </Button>
            </AppTooltip>
          )}
          <AppTooltip content={t('compare.close')} side="top">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t('compare.close')}

              onClick={onClose}
            >
              <X className="size-3.5" aria-hidden="true" />
            </Button>
          </AppTooltip>
        </div>
      </div>

      <div className="git-compare-header-meta">
        <div
          className="git-compare-subtabs"
          role="tablist"
          aria-label={t('compare.title')}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault();
              onChangeTab(activeTab === 'files' ? 'commits' : 'files');
            } else if (e.key === 'Home') {
              e.preventDefault();
              onChangeTab('files');
            } else if (e.key === 'End') {
              e.preventDefault();
              onChangeTab('commits');
            }
          }}
        >
          <button
            type="button"
            role="tab"
            tabIndex={activeTab === 'files' ? 0 : -1}
            aria-selected={activeTab === 'files'}
            className="git-compare-subtab-btn"
            onClick={() => onChangeTab('files')}
          >
            <FileDiff className="size-3.5" aria-hidden="true" />
            <span>{t('compare.tabFiles', { count: fileCount })}</span>
          </button>
          <button
            type="button"
            role="tab"
            tabIndex={activeTab === 'commits' ? 0 : -1}
            aria-selected={activeTab === 'commits'}
            className="git-compare-subtab-btn"
            onClick={() => onChangeTab('commits')}
          >
            <GitCommitHorizontal className="size-3.5" aria-hidden="true" />
            <span>{t('compare.tabCommits', { count: commitCount })}</span>
          </button>
        </div>

        {hasSummary && (
          <div className="git-compare-stats">
            <span className="text-xs text-muted-foreground">
              {t('compare.aheadBehind', { ahead, behind })}
            </span>
            <span className="git-stat-added">+{formatNumber(totalAdded)}</span>
            <span className="git-stat-removed">-{formatNumber(totalRemoved)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export interface CompareCommitsListProps {
  commits: readonly GitCommit[];
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}

export function CompareCommitsList({
  commits,
  isLoading,
  error,
  onRetry,
}: CompareCommitsListProps) {
  const { t, locale } = useUiTranslation('git');
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
    [locale],
  );

  if (isLoading) {
    return (
      <div className="p-6 text-xs text-muted-foreground" role="status" aria-busy="true">
        {t('board.loading')}
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-xs text-destructive">
        <p className="m-0 max-w-md">{error instanceof Error ? error.message : String(error)}</p>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {t('board.retry')}
        </Button>
      </div>
    );
  }
  if (commits.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-xs text-muted-foreground">
        <GitCommitHorizontal className="size-6 opacity-45" aria-hidden="true" />
        <p className="m-0">{t('compare.emptyCommits')}</p>
      </div>
    );
  }

  return (
    <div className="git-compare-commits-list">
      {commits.map((commit) => {
        const parsedDate = new Date(commit.date);
        const dateLabel = Number.isNaN(parsedDate.getTime())
          ? commit.date
          : dateFormat.format(parsedDate);
        return (
          <div key={commit.oid} className="git-compare-commit-row">
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate text-sm font-medium text-foreground">
                {commit.subject || t('history.untitled')}
              </p>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                <span className="truncate">{commit.author}</span>
                <span>{dateLabel}</span>
              </div>
            </div>
            <span className="git-commit-oid shrink-0 font-mono text-xs text-muted-foreground">
              {commit.oid.slice(0, 7)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export interface CompareSingleFileViewProps {
  projectId: string;
  worktreeId: string;
  baseRef: string;
  headRef: string;
  file: GitCommitFileSummary;
  split: boolean;
  ignoreWhitespace: boolean;
}

export function CompareSingleFileView({
  projectId,
  worktreeId,
  baseRef,
  headRef,
  file,
  split,
  ignoreWhitespace,
}: CompareSingleFileViewProps) {
  const { t } = useUiTranslation('git');
  const pairQuery = useGitCompareFilePair(
    projectId,
    worktreeId,
    baseRef,
    headRef,
    file.path,
    file.previousPath,
    !file.binary,
  );

  if (file.binary) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-xs text-muted-foreground">
        {t('diff.binary')}
      </div>
    );
  }
  if (pairQuery.isLoading) {
    return (
      <div
        className="flex flex-1 items-center justify-center p-8 text-xs text-muted-foreground"
        role="status"
        aria-busy="true"
      >
        {t('board.loading')}
      </div>
    );
  }
  if (pairQuery.error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-xs text-destructive">
        <p className="m-0 max-w-md">
          {pairQuery.error instanceof Error ? pairQuery.error.message : String(pairQuery.error)}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => void pairQuery.refetch()}>
          {t('board.retry')}
        </Button>
      </div>
    );
  }
  if (!pairQuery.data || pairQuery.data.binary) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-xs text-muted-foreground">
        {t('diff.binary')}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {pairQuery.data.truncated && (
        <div className="border-b border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
          {t('compare.truncatedNotice')}
        </div>
      )}
      <div className="min-h-0 flex-1">
        <CodeDiffEditor
          projectId={projectId}
          filePath={file.path}
          originalValue={pairQuery.data.originalText}
          modifiedValue={pairQuery.data.modifiedText}
          renderSideBySide={split}
          ignoreTrimWhitespace={ignoreWhitespace}
          hideUnchangedRegions
          readOnly
          height="100%"
        />
      </div>
    </div>
  );
}

const SKELETON_ROWS = [0, 1, 2, 3];

export function DetailDiffSkeleton() {
  const { t } = useUiTranslation('git');
  return (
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
  );
}

export function DetailDiffError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useUiTranslation('git');
  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 p-8 text-center text-xs text-destructive">
      <p className="m-0 max-w-md">{error instanceof Error ? error.message : String(error)}</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {t('board.retry')}
      </Button>
    </div>
  );
}

export function DetailDiffEmpty({
  isEmptyFilter,
  onClearFilter,
}: {
  isEmptyFilter: boolean;
  onClearFilter: () => void;
}) {
  const { t } = useUiTranslation('git');
  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 p-8 text-center text-xs text-muted-foreground">
      <FileDiff className="w-6 h-6 opacity-45" aria-hidden="true" />
      <p className="m-0">{isEmptyFilter ? t('diff.noMatchingFiles') : t('diff.empty')}</p>
      {isEmptyFilter && (
        <Button type="button" variant="outline" size="sm" onClick={onClearFilter}>
          {t('diff.clearFilter')}
        </Button>
      )}
    </div>
  );
}

export function CompareStreamFallback({ onSwitchToSingle }: { onSwitchToSingle: () => void }) {
  const { t } = useUiTranslation('git');
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-xs text-muted-foreground">
      <FileDiff className="w-6 h-6 opacity-45" aria-hidden="true" />
      <p className="m-0">{t('diff.streamCompareFallback')}</p>
      <Button type="button" variant="outline" size="sm" onClick={onSwitchToSingle}>
        {t('diff.readingModeSingle')}
      </Button>
    </div>
  );
}

export function CompareAiReviewSection({
  data,
  isPending,
  error,
  onRetry,
}: {
  data?: CompareAiReviewResponse;
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const { t } = useUiTranslation('git');
  return (
    <div className="max-h-64 overflow-y-auto border-b border-border bg-muted/20 p-3">
      {isPending ? (
        <div className="text-xs text-muted-foreground" role="status" aria-busy="true">
          {t('board.loading')}
        </div>
      ) : error ? (
        <div className="flex items-center justify-between gap-2 text-xs text-destructive">
          <span className="truncate">{error instanceof Error ? error.message : String(error)}</span>
          <Button type="button" variant="outline" size="xs" onClick={onRetry}>
            {t('board.retry')}
          </Button>
        </div>
      ) : data ? (
        <ComparePreReviewPanel data={data} />
      ) : null}
    </div>
  );
}
