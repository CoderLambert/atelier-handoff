/**
 * @file 展示 Git 提交历史顶部的关键词搜索与筛选工具栏。
 * @implementation 提供防抖搜索输入、作者与时间快捷下拉及当前分支统计状态展示。
 * @updated 2026-12-30T04:38:00-08:00
 */
import { memo } from 'react';
import { GitCompareArrows } from 'lucide-react';
import { OptionsSelect } from '@components/options-select';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { GitCollapsibleSearch } from './collapsible-search';

export interface GitCommitToolbarProps {
  currentBranchName: string;
  totalCount: number;
  authors: string[];
  searchInput: string;
  onSearchInputChange: (query: string) => void;
  authorFilter: string;
  onAuthorFilterChange: (author: string) => void;
  timeFilter: string;
  onTimeFilterChange: (time: string) => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  onOpenCompare?: () => void;
}

export const GitCommitToolbar = memo(function GitCommitToolbar({
  currentBranchName,
  totalCount,
  authors,
  searchInput,
  onSearchInputChange,
  authorFilter,
  onAuthorFilterChange,
  timeFilter,
  onTimeFilterChange,
  hasActiveFilters,
  onResetFilters,
  onOpenCompare,
}: GitCommitToolbarProps) {
  const { t } = useUiTranslation('git');

  return (
    <div className="git-commit-toolbar">
      <div className="git-commit-toolbar-filters">
        <GitCollapsibleSearch
          label={t('history.searchPlaceholder')}
          value={searchInput}
          onValueChange={onSearchInputChange}
        />

        {/* 作者筛选下拉 */}
        <OptionsSelect
          size="sm"
          className="max-w-44"
          aria-label={t('history.filterAuthor')}
          value={authorFilter}
          options={[
            { value: 'all', label: t('history.allAuthors') },
            ...authors.map((author) => ({ value: author, label: author })),
          ]}
          onValueChange={onAuthorFilterChange}
        />

        {/* 时间范围筛选下拉 */}
        <OptionsSelect
          size="sm"
          aria-label={t('history.filterTime')}
          value={timeFilter}
          options={[
            { value: 'all', label: t('history.allTime') },
            { value: '7d', label: t('history.past7Days') },
            { value: '30d', label: t('history.past30Days') },
          ]}
          onValueChange={onTimeFilterChange}
        />

        {/* 重置筛选按钮 */}
        {hasActiveFilters && (
          <button type="button" className="git-reset-filters-btn" onClick={onResetFilters}>
            {t('history.resetFilters')}
          </button>
        )}
      </div>

      {/* 右侧统计区 */}
      <div className="git-commit-toolbar-stats">
        {onOpenCompare && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="gap-1.5"
            data-hint-weight="110"
            onClick={onOpenCompare}
          >
            <GitCompareArrows className="size-3.5" aria-hidden="true" />
            <span>{t('compare.openButton')}</span>
          </Button>
        )}
        <span className="git-active-branch-pill">{currentBranchName}</span>
        <span className="git-commit-count-label">
          {t('history.commitCount', { count: totalCount })}
        </span>
      </div>
    </div>
  );
});
