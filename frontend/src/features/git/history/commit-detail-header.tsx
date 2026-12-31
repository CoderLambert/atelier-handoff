/**
 * @file 渲染提交摘要信息与全宽审查中的返回入口。
 * @implementation 摘要完整展示标题与作者，审查时压缩为单行。两种模式共用复制完整 Hash 与询问提交操作。
 * @updated 2027-01-01T00:48:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  GitCommitHorizontal,
  GitCompareArrows,
  Maximize2,
  MessagesSquare,
  X,
} from 'lucide-react';
import { Button } from '@components/ui/button';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import type { GitCommit } from '@shared/git/git-workbench';
import { formatCommitDate } from './use-compare-viewed-state';

interface CommitDetailHeaderProps {
  commitOid: string;
  commitInfo?: GitCommit;
  isFullscreen: boolean;
  onOpenReview?: () => void;
  onBack?: () => void;
  onAskCommit?: () => void;
  onClose: () => void;
  showToast?: (message: string, type?: 'success' | 'error') => void;
}

export function CommitDetailHeader({
  commitOid,
  commitInfo,
  isFullscreen,
  onOpenReview,
  onBack,
  onAskCommit,
  onClose,
  showToast,
}: CommitDetailHeaderProps) {
  const { t, locale } = useUiTranslation('git');
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  const subject = commitInfo ? commitInfo.subject || t('history.untitled') : commitOid.slice(0, 10);
  const date = formatCommitDate(commitInfo?.date, locale);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  async function copyHash() {
    try {
      await navigator.clipboard.writeText(commitOid);
      setCopied(true);
      showToast?.(t('diff.hashCopied'), 'success');
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast?.(t('history.copyHashFailed'), 'error');
    }
  }

  const hash = (
    <AppTooltip content={commitOid}>
      <button
        type="button"
        className="git-commit-detail-hash-btn"
        onClick={() => void copyHash()}
        aria-label={t('diff.copyHash')}
      >
        {!isFullscreen && <GitCommitHorizontal size={16} aria-hidden="true" />}
        <code>{commitOid.slice(0, 8)}</code>
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      </button>
    </AppTooltip>
  );
  const ask = onAskCommit && (
    <Button variant="secondary" className="git-commit-ask shrink-0" size="sm" onClick={onAskCommit}>
      <MessagesSquare data-icon="inline-start" aria-hidden="true" />
      {t('history.askCommit')}
    </Button>
  );

  if (isFullscreen) {
    return (
      <header className="git-commit-review-header">
        <Button variant="outline" size="sm" className="shrink-0" onClick={onBack ?? onClose}>
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          {t('history.backToSummary')}
        </Button>
        {hash}
        <AppTooltip content={subject}>
          <h2 className="m-0 min-w-0 flex-1 truncate text-sm font-semibold">{subject}</h2>
        </AppTooltip>
        {ask}
      </header>
    );
  }

  return (
    <header className="git-commit-detail-header">
      <div className="git-commit-detail-top-row">
        <span className="flex-1">{t('history.commitDetail')}</span>
        {onOpenReview && (
          <AppTooltip content={t('diff.fullscreenEnter')}>
            <Button
              variant="ghost"
              size="icon-sm"
              data-review-entry="expand"
              aria-label={t('diff.fullscreenEnter')}
              onClick={onOpenReview}
            >
              <Maximize2 aria-hidden="true" />
            </Button>
          </AppTooltip>
        )}
        <AppTooltip content={t('diff.closeDetail')}>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label={t('diff.closeDetail')}
          >
            <X aria-hidden="true" />
          </Button>
        </AppTooltip>
      </div>
      <div className="git-commit-detail-meta">
        {hash}
        <h2 className="git-commit-subject m-0">{subject}</h2>
        <div className="git-commit-meta-identity">
          {commitInfo?.author && (
            <>
              <span className="git-commit-author-initial" aria-hidden="true">
                {Array.from(commitInfo.author)[0]}
              </span>
              <AppTooltip content={commitInfo.author}>
                <span className="truncate">{commitInfo.author}</span>
              </AppTooltip>
            </>
          )}
          {date && (
            <time dateTime={commitInfo?.date} className="ms-auto shrink-0 tabular-nums">
              {date}
            </time>
          )}
        </div>
        {ask || (onOpenReview && commitInfo?.parents?.length) ? (
          <div className="flex flex-wrap items-center gap-2">
            {ask}
            {onOpenReview && Boolean(commitInfo?.parents?.length) && (
              <Button variant="outline" size="sm" data-review-entry="parent" onClick={onOpenReview}>
                <GitCompareArrows data-icon="inline-start" aria-hidden="true" />
                {t('history.compareParent')}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </header>
  );
}
