/**
 * @file 渲染提交详情顶部标题行、全屏/关闭操作按钮与提交元信息轨。
 * @implementation 从 GitCommitDetailPane 拆分出的单一职责头部组件，提供 Hash 复制、作者/日期与增删统计展示。
 * @updated 2026-12-29T03:50:00-08:00
 */
import { Check, Copy, Maximize2, Minimize2, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { GitCommit } from '@shared/git/git-workbench';
import { AppTooltip } from '@components/ui/tooltip';

export interface CommitDetailHeaderProps {
  commitOid: string;
  commitInfo?: GitCommit;
  formattedDate: string;
  copied: boolean;
  onCopyHash: () => void;
  hasSummary: boolean;
  fileCount: number;
  totalAdded: number;
  totalRemoved: number;
  formatNumber: (value: number) => string;
  isFullscreen: boolean;
  onToggleFullscreen?: () => void;
  onClose: () => void;
}

export function CommitDetailHeader({
  commitOid,
  commitInfo,
  formattedDate,
  copied,
  onCopyHash,
  hasSummary,
  fileCount,
  totalAdded,
  totalRemoved,
  formatNumber,
  isFullscreen,
  onToggleFullscreen,
  onClose,
}: CommitDetailHeaderProps) {
  const { t } = useUiTranslation('git');

  return (
    <div className="git-commit-detail-header">
      <div className="git-commit-detail-top-row">
        <AppTooltip content={commitInfo?.subject ?? commitOid} side="top">
          <h2 className="git-commit-subject m-0">
            {commitInfo?.subject ?? commitOid.slice(0, 10)}
          </h2>
        </AppTooltip>

        <div className="flex items-center gap-1 shrink-0">
          {onToggleFullscreen && (
            <AppTooltip
              content={t(isFullscreen ? 'diff.fullscreenExit' : 'diff.fullscreenEnter')}
              side="top"
            >
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
                aria-pressed={isFullscreen}
                aria-label={t(isFullscreen ? 'diff.fullscreenExit' : 'diff.fullscreenEnter')}

                onClick={onToggleFullscreen}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </Button>
            </AppTooltip>
          )}
          <AppTooltip content={t('diff.closeDetail')} side="top">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={onClose}
              aria-label={t('diff.closeDetail')}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </Button>
          </AppTooltip>
        </div>
      </div>

      <div className="git-commit-detail-meta">
        <div className="git-commit-meta-identity">
          <AppTooltip content={`${t('diff.copyHash')} (${commitOid})`} side="top">
            <button
              type="button"
              className="git-commit-detail-hash-btn"
              onClick={onCopyHash}
              aria-label={t('diff.copyHash')}
            >
              <code>{commitOid.slice(0, 10)}</code>
              {copied ? (
                <Check className="w-3 h-3 text-primary" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
              )}
            </button>
          </AppTooltip>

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

        {hasSummary && (
          <div className="git-commit-meta-stats">
            <span>{t('diff.filesCount', { count: fileCount })}</span>
            {totalAdded > 0 && (
              <span className="git-diff-added font-mono">+{formatNumber(totalAdded)}</span>
            )}
            {totalRemoved > 0 && (
              <span className="git-diff-removed font-mono">−{formatNumber(totalRemoved)}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
