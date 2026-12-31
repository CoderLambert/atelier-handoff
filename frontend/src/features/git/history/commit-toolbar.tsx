/**
 * @file 展示 Git 提交历史顶部的关键词搜索与筛选工具栏。
 * @implementation 常驻搜索框、分支入口与对比按钮共用一行，将作者和时间条件收进可重置的筛选弹层。
 * @updated 2027-01-01T00:50:00+08:00
 */
import { memo, useId, useRef, type ReactNode } from 'react';
import { GitCompareArrows, Search, SlidersHorizontal, X } from 'lucide-react';
import { OptionsSelect } from '@components/options-select';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { Input } from '@components/ui/input';
import { Field, FieldLabel } from '@components/ui/field';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { AppTooltip } from '@components/ui/tooltip';

export interface GitCommitToolbarProps {
  branchPicker?: ReactNode;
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
  branchPicker,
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

  const id = useId();
  const search = useRef<HTMLInputElement>(null);
  const filterCount = Number(authorFilter !== 'all') + Number(timeFilter !== 'all');
  const filterLabel = filterCount
    ? t('board.activeFilters', { count: filterCount })
    : t('board.filters');
  const summary = currentBranchName + ' · ' + t('history.commitCount', { count: totalCount });
  return (
    <div className="git-commit-toolbar" role="group" aria-label={summary}>
      <div className="git-history-search">
        <Search aria-hidden="true" />
        <Input
          ref={search}
          type="search"
          className="h-(--ui-size-sm) bg-muted/50 pl-8"
          placeholder={t('history.searchPlaceholder')}
          aria-label={t('history.searchPlaceholder')}
          value={searchInput}
          onChange={(event) => onSearchInputChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && searchInput && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              onSearchInputChange('');
            }
          }}
        />
      </div>
      {branchPicker}
      <Popover>
        <AppTooltip content={filterLabel}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant={filterCount ? 'secondary' : 'ghost'}
              size="sm"
              className="git-commit-filter px-1.5"
              aria-label={filterLabel}
            >
              <SlidersHorizontal data-icon="inline-start" aria-hidden="true" />
              <span className="git-commit-action-label">{t('board.filters')}</span>
              {filterCount > 0 && <span className="tabular-nums">{filterCount}</span>}
            </Button>
          </PopoverTrigger>
        </AppTooltip>
        <PopoverContent side="bottom" className="grid w-64 gap-4" aria-label={t('board.filters')}>
          <Field>
            <FieldLabel htmlFor={id + '-author'}>{t('history.filterAuthor')}</FieldLabel>
            <OptionsSelect
              id={id + '-author'}
              size="sm"
              className="w-full"
              value={authorFilter}
              options={[
                { value: 'all', label: t('history.allAuthors') },
                ...Array.from(new Set([authorFilter, ...authors]))
                  .filter((author) => author !== 'all')
                  .map((author) => ({ value: author, label: author })),
              ]}
              onValueChange={onAuthorFilterChange}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={id + '-time'}>{t('history.filterTime')}</FieldLabel>
            <OptionsSelect
              id={id + '-time'}
              size="sm"
              className="w-full"
              value={timeFilter}
              options={[
                { value: 'all', label: t('history.allTime') },
                { value: '7d', label: t('history.past7Days') },
                { value: '30d', label: t('history.past30Days') },
              ]}
              onValueChange={onTimeFilterChange}
            />
          </Field>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasActiveFilters}
            onClick={onResetFilters}
          >
            {t('history.resetFilters')}
          </Button>
        </PopoverContent>
      </Popover>
      {hasActiveFilters && (
        <AppTooltip content={t('history.resetFilters')}>
          <Button
            size="icon-sm"
            type="button"
            variant="ghost"
            aria-label={t('history.resetFilters')}
            onClick={() => {
              onResetFilters();
              search.current?.focus();
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </AppTooltip>
      )}
      {onOpenCompare && (
        <AppTooltip content={t('compare.openButton')}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="git-commit-compare px-1.5"
            data-hint-weight="110"
            aria-label={t('compare.openButton')}
            onClick={onOpenCompare}
          >
            <GitCompareArrows data-icon="inline-start" aria-hidden="true" />
            <span className="git-commit-action-label">{t('compare.openButton')}</span>
          </Button>
        </AppTooltip>
      )}
      <AppTooltip content={summary}>
        <span className="git-commit-count-label">
          {t('history.commitCount', { count: totalCount })}
        </span>
      </AppTooltip>
    </div>
  );
});
