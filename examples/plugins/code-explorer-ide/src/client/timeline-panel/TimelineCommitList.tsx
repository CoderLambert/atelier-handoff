/**
 * @file TimelinePanel 的提交历史列表视图组件。
 * @implementation 从 TimelinePanel 拆离 listbox 提交条目渲染职责，支持加载/错误/空态、相对时间提示、键盘激活高亮与分页加载更多。
 * @updated 2026-12-29T23:45:00-08:00
 */
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import { GitCommitHorizontal } from 'lucide-react';
import { HostTooltip } from '../host-ui-registry';
import { usePluginI18n } from '../i18n';
import { formatRelativeTimelineTime, type TimelineCommitEntry } from '../timeline-utils';

export interface TimelineCommitListProps {
  readonly listRef: RefObject<HTMLDivElement | null>;
  readonly bodyHeight: number;
  readonly commits: readonly TimelineCommitEntry[];
  readonly loading: boolean;
  readonly loadingMore: boolean;
  readonly hasMore: boolean;
  readonly error: string | null;
  readonly safeActiveIndex: number;
  readonly nowMs: number;
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
  readonly onSelectCommit: (commit: TimelineCommitEntry, index: number) => void;
  readonly onLoadMore: () => void;
}

export function TimelineCommitList({
  listRef,
  bodyHeight,
  commits,
  loading,
  loadingMore,
  hasMore,
  error,
  safeActiveIndex,
  nowMs,
  onKeyDown,
  onSelectCommit,
  onLoadMore,
}: TimelineCommitListProps) {
  const { locale, t } = usePluginI18n();

  return (
    <div
      role="presentation"
      className="ce-timeline-body"
      style={{ height: `${bodyHeight}px` }}
      onKeyDown={onKeyDown}
    >
      <div
        ref={listRef}
        className="ce-timeline-list"
        role="listbox"
        aria-label={t('timeline.title')}
      >
        {loading && commits.length === 0 ? (
          <div className="ce-timeline-empty">{t('timeline.loading')}</div>
        ) : error ? (
          <div className="ce-timeline-empty ce-timeline-empty--error">{error}</div>
        ) : commits.length === 0 ? (
          <div className="ce-timeline-empty">{t('timeline.empty')}</div>
        ) : (
          <>
            {commits.map((commit, idx) => {
              const shortOid = commit.oid.slice(0, 7);
              const relTime = formatRelativeTimelineTime(commit.authoredAt, nowMs, locale);
              const isActive = idx === safeActiveIndex;
              const tooltip = `${shortOid} · ${commit.summary}\n${commit.author} · ${commit.authoredAt}`;
              return (
                <HostTooltip key={commit.oid} content={tooltip}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    data-active={isActive || undefined}
                    className="ce-timeline-item"
                    onClick={() => onSelectCommit(commit, idx)}
                  >
                    <GitCommitHorizontal
                      size={13}
                      className="ce-timeline-commit-icon"
                      aria-hidden="true"
                    />
                    <span className="ce-timeline-summary">{commit.summary || shortOid}</span>
                    <span className="ce-timeline-meta">{relTime || commit.author}</span>
                  </button>
                </HostTooltip>
              );
            })}
            {hasMore && (
              <button
                type="button"
                className="ce-timeline-load-more"
                disabled={loadingMore}
                onClick={onLoadMore}
              >
                {loadingMore ? t('timeline.loading') : t('timeline.loadMore')}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
