/**
 * @file 展示 Git 提交记录时间线列表与无限滚动加载状态。
 * @implementation 复用日期和时间格式化器与泳道布局，IntersectionObserver 自动分页遇错后保留已有提交，等待用户重试。
 * @updated 2027-01-01T00:53:00+08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { TooltipProvider } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import type { GitCommit } from '@shared/git/git-workbench';
import { computeCommitGraphLayout } from './commit-graph-layout';
import { GitCommitRow } from './commit-row';
import { GitCommitSkeleton } from './commit-skeleton';

export interface GitCommitListProps {
  commits: GitCommit[];
  selectedCommitOid?: string;
  onSelectCommit: (oid: string) => void;
  searchHighlightQuery: string;
  hasActiveFilters: boolean;
  dateFormat: Intl.DateTimeFormat;
  hasNextPage?: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  onFetchNextPage: () => void;
  onContextMenuCommit?: (commit: GitCommit, e: React.MouseEvent) => void;
}

export function GitCommitList({
  commits,
  selectedCommitOid,
  onSelectCommit,
  searchHighlightQuery,
  hasActiveFilters,
  dateFormat,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  onFetchNextPage,
  onContextMenuCommit,
}: GitCommitListProps) {
  const { t } = useUiTranslation('git');
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const isLoadingMoreRef = useRef(false);
  const canLoadMore =
    commits.length > 0 && hasNextPage && !isFetchNextPageError && !isFetchingNextPage;

  const [today, setToday] = useState(() => new Date().toDateString());
  useEffect(() => {
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const timer = setTimeout(
      () => setToday(new Date().toDateString()),
      midnight.getTime() - Date.now(),
    );
    return () => clearTimeout(timer);
  }, [today]);

  const timeFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(dateFormat.resolvedOptions().locale, {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
    [dateFormat],
  );
  const graphLayout = useMemo(() => computeCommitGraphLayout(commits), [commits]);

  // 监听底部 1px 哨兵，在距底部 240px 时触发下一页加载
  useEffect(() => {
    const container = scrollContainerRef.current;
    const sentinel = sentinelRef.current;
    if (!container || !sentinel || !canLoadMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting && !isLoadingMoreRef.current) {
          isLoadingMoreRef.current = true;
          onFetchNextPage();
        }
      },
      {
        root: container,
        rootMargin: '0px 0px 240px 0px',
        threshold: 0,
      },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [canLoadMore, onFetchNextPage]);

  // 当加载完成时释放状态锁
  useEffect(() => {
    if (!isFetchingNextPage) {
      isLoadingMoreRef.current = false;
    }
  }, [isFetchingNextPage]);

  const handleCopyHash = useCallback(async (oid: string) => {
    try {
      await navigator.clipboard.writeText(oid);
      setCopiedHash(oid);
      setTimeout(() => {
        setCopiedHash((prev) => (prev === oid ? null : prev));
      }, 2000);
    } catch {
      /* Clipboard API may be unavailable or denied; skip copied indicator */
    }
  }, []);

  if (commits.length === 0) {
    return (
      <div className="git-history-list" ref={scrollContainerRef}>
        <div className="git-empty-commits">
          <Search className="git-empty-icon" aria-hidden="true" />
          <p className="git-empty-title">
            {hasActiveFilters ? t('history.noMatchingCommits') : t('history.empty')}
          </p>
          {hasActiveFilters && (
            <p className="git-empty-desc">{t('history.noMatchingCommitsHint')}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="git-history-list" ref={scrollContainerRef}>
      <TooltipProvider disableHoverableContent>
        <ul>
          {commits.map((item, index) => (
            <GitCommitRow
              key={item.oid}
              commit={item}
              isSelected={item.oid === selectedCommitOid}
              isCopied={copiedHash === item.oid}
              dateFormat={dateFormat}
              timeFormat={timeFormat}
              today={today}
              searchHighlightQuery={searchHighlightQuery}
              graphRow={graphLayout.rows[index]}
              graphMaxLanes={graphLayout.maxLanes}
              onSelect={onSelectCommit}
              onCopyHash={handleCopyHash}
              onContextMenu={onContextMenuCommit}
            />
          ))}
        </ul>
      </TooltipProvider>

      {/* 底部骨架屏加载中状态 */}
      {isFetchingNextPage && <GitCommitSkeleton />}

      {/* 底部已加载全部状态 */}
      {!hasNextPage && !isFetchNextPageError && (
        <div className="git-end-of-list">
          <span className="git-end-line" aria-hidden="true" />
          <span className="git-end-text">{t('history.initialCommit')}</span>
          <span className="git-end-line" aria-hidden="true" />
        </div>
      )}

      {/* 底部加载失败重试条 */}
      {isFetchNextPageError && (
        <div className="git-load-failed">
          <button type="button" className="git-retry-button" onClick={onFetchNextPage}>
            <RotateCcw size={13} aria-hidden="true" />
            <span>{t('history.loadFailed')}</span>
          </button>
        </div>
      )}

      {/* 1px 透明哨兵元素 */}
      <div ref={sentinelRef} style={{ height: 1 }} aria-hidden="true" />
    </div>
  );
}
