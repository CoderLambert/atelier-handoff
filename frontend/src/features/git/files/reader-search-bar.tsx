/**
 * @file 提供 Git 文件阅读器的文件内搜索栏组件。
 * @implementation 封装关键词输入、区分大小写切换、匹配计数展示及上下项跳转与关闭控制。
 * @updated 2026-12-04T06:38:00Z
 */
import type { RefObject } from 'react';
import { CaseSensitive, ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export function GitReaderSearchBar({
  inputRef,
  searchQuery,
  effectiveQuery,
  caseSensitive,
  totalMatches,
  activeMatchIndex,
  onSearchQueryChange,
  onToggleCaseSensitive,
  onStepMatch,
  onClose,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  effectiveQuery: string;
  caseSensitive: boolean;
  totalMatches: number;
  activeMatchIndex: number;
  onSearchQueryChange: (value: string) => void;
  onToggleCaseSensitive: () => void;
  onStepMatch: (delta: number) => void;
  onClose: () => void;
}) {
  const { t } = useUiTranslation('git');

  return (
    <div className="git-reader-search" role="search" aria-label={t('diff.searchFile')}>
      <div className="git-reader-search-box">
        <Search className="git-reader-search-icon" aria-hidden="true" />
        <Input
          ref={inputRef}
          type="search"
          className="git-reader-search-input"
          value={searchQuery}
          onChange={(event) => onSearchQueryChange(event.target.value)}
          placeholder={t('diff.searchPlaceholder')}
          aria-label={t('diff.searchPlaceholder')}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              onStepMatch(event.shiftKey ? -1 : 1);
            }
          }}
        />
      </div>
      <AppTooltip content={t('diff.searchCaseSensitive')} side="top">
        <Button
          type="button"
          variant={caseSensitive ? 'secondary' : 'ghost'}
          size="icon-xs"
          aria-pressed={caseSensitive}

          aria-label={t('diff.searchCaseSensitive')}
          onClick={onToggleCaseSensitive}
        >
          <CaseSensitive aria-hidden="true" />
        </Button>
      </AppTooltip>
      <span className="git-reader-search-count" aria-live="polite">
        {effectiveQuery
          ? totalMatches > 0
            ? t('diff.searchCount', { current: activeMatchIndex + 1, total: totalMatches })
            : t('diff.searchNoResults')
          : null}
      </span>
      <AppTooltip content={t('diff.searchPrev')} side="top">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={totalMatches === 0}

          aria-label={t('diff.searchPrev')}
          onClick={() => onStepMatch(-1)}
        >
          <ChevronUp aria-hidden="true" />
        </Button>
      </AppTooltip>
      <AppTooltip content={t('diff.searchNext')} side="top">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={totalMatches === 0}

          aria-label={t('diff.searchNext')}
          onClick={() => onStepMatch(1)}
        >
          <ChevronDown aria-hidden="true" />
        </Button>
      </AppTooltip>
      <AppTooltip content={t('diff.searchClose')} side="top">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"

          aria-label={t('diff.searchClose')}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </AppTooltip>
    </div>
  );
}
