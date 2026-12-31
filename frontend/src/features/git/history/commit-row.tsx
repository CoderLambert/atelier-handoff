/**
 * @file 呈现 Git 提交时间线列表中的单个提交行。
 * @implementation 按单行排列泳道、引用、主题、作者和本地时间，同级按钮隔离选择与复制，仅对截断主题和引用显示提示。
 * @updated 2027-01-01T00:53:00+08:00
 */
import { memo } from 'react';
import { Check, Copy } from 'lucide-react';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import type { GitCommit } from '@shared/git/git-workbench';
import type { CommitGraphRowLayout } from './commit-graph-layout';
import { CommitGraphCell } from './commit-graph-svg';
import { CommitRefBadges } from './commit-ref-badges';
import { highlightMatch } from './highlight-match';

export interface GitCommitRowProps {
  commit: GitCommit;
  isSelected: boolean;
  isCopied: boolean;
  dateFormat: Intl.DateTimeFormat;
  timeFormat: Intl.DateTimeFormat;
  today: string;
  searchHighlightQuery: string;
  graphRow?: CommitGraphRowLayout;
  graphMaxLanes?: number;
  onSelect: (oid: string) => void;
  onCopyHash: (oid: string) => Promise<void>;
  onContextMenu?: (commit: GitCommit, e: React.MouseEvent) => void;
}

export const GitCommitRow = memo(function GitCommitRow({
  commit,
  isSelected,
  isCopied,
  dateFormat,
  timeFormat,
  today,
  searchHighlightQuery,
  graphRow,
  graphMaxLanes,
  onSelect,
  onCopyHash,
  onContextMenu,
}: GitCommitRowProps) {
  const { t } = useUiTranslation('git');

  const subject = commit.subject || t('history.untitled');
  const date = new Date(commit.date);
  const formatter = date.toDateString() === today ? timeFormat : dateFormat;
  const shortHash = commit.oid.slice(0, 8);
  const CopyIcon = isCopied ? Check : Copy;

  return (
    <li
      className="git-commit-row"
      data-selected={isSelected}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu?.(commit, e);
      }}
    >
      <button
        type="button"
        className="git-commit-main"
        aria-pressed={isSelected}
        onClick={() => onSelect(commit.oid)}
      >
        {graphRow && graphMaxLanes !== undefined && graphMaxLanes > 0 ? (
          <CommitGraphCell row={graphRow} maxLanes={graphMaxLanes} />
        ) : (
          <span className="git-commit-dot" aria-hidden="true" />
        )}
        <span className="git-commit-title-row">
          <CommitRefBadges refs={commit.refs} />
          <AppTooltip
            content={subject}
            onPointerMove={(event) => {
              const title = event.currentTarget;
              if (title.scrollWidth <= title.clientWidth) event.preventDefault();
            }}
          >
            <span className="git-commit-title">
              {highlightMatch(subject, searchHighlightQuery)}
            </span>
          </AppTooltip>
        </span>
        <span className="git-commit-author">
          {highlightMatch(commit.author, searchHighlightQuery)}
        </span>
        <time className="git-commit-time" dateTime={commit.date}>
          {formatter.format(date)}
        </time>
      </button>
      <button
        type="button"
        aria-label={`${t(isCopied ? 'history.hashCopied' : 'history.copyHash')} ${shortHash}`}
        className={`git-commit-hash-btn ${isCopied ? 'copied' : ''}`}
        onClick={() => void onCopyHash(commit.oid)}
      >
        <CopyIcon className="git-copy-icon" aria-hidden="true" />
        <span>{highlightMatch(shortHash, searchHighlightQuery)}</span>
      </button>
    </li>
  );
});
