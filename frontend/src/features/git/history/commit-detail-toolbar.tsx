/**
 * @file 渲染提交详情工具栏（文件树开关、双阅读模式切换、已审进度与差异视图操作）。
 * @implementation 从 GitCommitDetailPane 拆分出的单一职责工具栏组件，支持上一个/下一个文件跳转与 roving tabIndex 方向键切换阅读模式。
 * @updated 2027-01-01T00:50:00+08:00
 */
import {
  ChevronLeft,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  PanelLeft,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { GitDiffLayoutButton } from '../diff';
import type { CommitDetailReadingMode } from './commit-detail-preferences';
import { AppTooltip } from '@components/ui/tooltip';

export interface CommitDetailToolbarProps {
  navigation?: { index: number; count: number; move: (delta: 1 | -1) => void };
  fileCount: number;
  showTree: boolean;
  onToggleTree: () => void;
  readingMode: CommitDetailReadingMode;
  onChangeReadingMode: (mode: CommitDetailReadingMode) => void;
  viewedCount: number;
  viewedPercent: number;
  onResetViewed?: () => void;
  isResettingViewed?: boolean;
  hasTextDiff: boolean;
  split: boolean;
  onToggleSplit: () => void;
  ignoreWhitespace?: boolean;
  onToggleIgnoreWhitespace?: () => void;
  hasCollapsedFiles: boolean;
  hasExpandedFiles: boolean;
  onExpandAll: () => void;
  onCollapseAll: () => void;
}

export function CommitDetailToolbar({
  navigation,
  fileCount,
  showTree,
  onToggleTree,
  readingMode,
  onChangeReadingMode,
  viewedCount,
  viewedPercent,
  onResetViewed,
  isResettingViewed = false,
  hasTextDiff,
  split,
  onToggleSplit,
  ignoreWhitespace = false,
  onToggleIgnoreWhitespace,
  hasCollapsedFiles,
  hasExpandedFiles,
  onExpandAll,
  onCollapseAll,
}: CommitDetailToolbarProps) {
  const { t } = useUiTranslation('git');

  return (
    <div className="git-commit-file-bar">
      <div className="git-commit-detail-toolbar-left">
        <AppTooltip content={t('diff.toggleFileTree')} side="top">
          <Button
            type="button"
            variant={showTree ? 'secondary' : 'ghost'}
            size="icon-xs"
            data-hint-weight="110"
            aria-pressed={showTree}
            aria-label={t('diff.toggleFileTree')}

            onClick={onToggleTree}
          >
            <PanelLeft className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>

        {fileCount > 1 && (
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
              onChangeReadingMode(nextMode);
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
              onClick={() => onChangeReadingMode('single')}
            >
              {t('diff.readingModeSingle')}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={readingMode === 'stream'}
              tabIndex={readingMode === 'stream' ? 0 : -1}
              className="git-commit-detail-mode-btn"
              onClick={() => onChangeReadingMode('stream')}
            >
              {t('diff.readingModeStream')}
            </button>
          </div>
        )}

        <div className="git-commit-viewed-progress">
          <span className="git-commit-viewed-track" aria-hidden="true">
            <span className="git-commit-viewed-fill" style={{ width: `${viewedPercent}%` }} />
          </span>
          <span>{t('diff.viewedProgress', { viewed: viewedCount, total: fileCount })}</span>
          {viewedCount > 0 && onResetViewed && (
            <AppTooltip content={t('diff.resetViewed')} side="top">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="h-5 w-5 text-muted-foreground hover:text-foreground"
                aria-label={t('diff.resetViewed')}

                disabled={isResettingViewed}
                onClick={onResetViewed}
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
              </Button>
            </AppTooltip>
          )}
        </div>
      </div>

      <div className="git-file-actions ms-auto">
        {navigation && navigation.count > 1 && (
          <>
            <AppTooltip content={t('history.previousFile')}>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('history.previousFile')}
                onClick={() => navigation.move(-1)}
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
            </AppTooltip>
            <span className="text-xs tabular-nums whitespace-nowrap">
              {navigation.index + 1} / {navigation.count}
            </span>
            <AppTooltip content={t('history.nextFile')}>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('history.nextFile')}
                onClick={() => navigation.move(1)}
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </AppTooltip>
          </>
        )}
        {hasTextDiff && onToggleIgnoreWhitespace && (
          <AppTooltip content={t('diff.ignoreWhitespace')} side="top">
            <Button
              type="button"
              variant={ignoreWhitespace ? 'secondary' : 'ghost'}
              size="xs"
              className="h-6 px-1.5 font-mono text-2xs"
              data-hint-weight="110"
              aria-pressed={ignoreWhitespace}
              aria-label={t('diff.ignoreWhitespace')}

              onClick={onToggleIgnoreWhitespace}
            >
              {t('diff.ignoreWhitespaceShort')}
            </Button>
          </AppTooltip>
        )}
        {hasTextDiff && <GitDiffLayoutButton split={split} onToggle={onToggleSplit} />}
        {readingMode === 'stream' && fileCount > 1 && (
          <>
            {hasTextDiff && <span className="git-commit-toolbar-divider" aria-hidden="true" />}
            <AppTooltip content={t('diff.expandAll')} side="top">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                data-hint-weight="110"
                aria-label={t('diff.expandAll')}

                disabled={!hasCollapsedFiles}
                onClick={onExpandAll}
              >
                <ChevronsDown aria-hidden="true" />
              </Button>
            </AppTooltip>
            <AppTooltip content={t('diff.collapseAll')} side="top">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                data-hint-weight="110"
                aria-label={t('diff.collapseAll')}

                disabled={!hasExpandedFiles}
                onClick={onCollapseAll}
              >
                <ChevronsUp aria-hidden="true" />
              </Button>
            </AppTooltip>
          </>
        )}
      </div>
    </div>
  );
}
