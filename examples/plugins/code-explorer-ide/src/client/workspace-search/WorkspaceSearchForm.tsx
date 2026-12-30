/**
 * @file WorkspaceSearchSurface 的搜索/替换表单与筛选控制栏视图组件。
 * @implementation 从 WorkspaceSearchSurface 拆离表单渲染职责，复用 SearchInputControls、AstSearchControls 与 HostTooltip。
 * @updated 2026-12-29T23:45:00-08:00
 */
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Eraser,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { HostTooltip } from '../host-ui-registry';
import { usePluginI18n } from '../i18n';
import {
  AstLanguagePicker,
  AstRegexMisuseHint,
  AstTemplatesPopoverButton,
} from '../search/AstSearchControls';
import type { AstSearchLanguage } from '@atelier/plugin-sdk';
import type { AstSearchPreset } from '../search/ast-search-helpers';
import {
  ClearableCodeInput,
  SearchFilterDrawer,
  TextSearchFlags,
} from '../search/SearchInputControls';

export interface WorkspaceSearchFormProps {
  readonly isAstEngine: boolean;
  readonly query: string;
  readonly replaceQuery: string;
  readonly showReplace: boolean;
  readonly showFilters: boolean;
  readonly astLanguage: AstSearchLanguage;
  readonly astLanguageAuto: boolean;
  readonly astDeleteMatch: boolean;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly useRegex: boolean;
  readonly includePattern: string;
  readonly excludePattern: string;
  readonly hasActiveFilters: boolean;
  readonly showRegexMisuseHint: boolean;
  readonly loading: boolean;
  readonly replacing: boolean;
  readonly isResultStale: boolean;
  readonly groupedCount: number;
  readonly activeMatchIndex: number;
  readonly searchInputRef: RefObject<HTMLTextAreaElement | null>;
  readonly replaceInputRef: RefObject<HTMLTextAreaElement | null>;
  readonly onSubmit: (e?: FormEvent) => void;
  readonly onToggleReplace: () => void;
  readonly onQueryChange: (val: string) => void;
  readonly onClearQuery: () => void;
  readonly onSearchKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void;
  readonly onReplaceQueryChange: (val: string) => void;
  readonly onClearReplaceQuery: () => void;
  readonly onToggleAstDeleteMatch: () => void;
  readonly onRequestReplaceAll: () => void;
  readonly onSwitchToRegex: () => void;
  readonly onAstLanguageChange: (lang: AstSearchLanguage) => void;
  readonly onToggleCase: () => void;
  readonly onToggleWholeWord: () => void;
  readonly onToggleRegex: () => void;
  readonly onToggleFilters: () => void;
  readonly onApplyAstPreset: (preset: AstSearchPreset) => void;
  readonly onIncludeChange: (val: string) => void;
  readonly onExcludeChange: (val: string) => void;
}

export function WorkspaceSearchForm({
  isAstEngine,
  query,
  replaceQuery,
  showReplace,
  showFilters,
  astLanguage,
  astLanguageAuto,
  astDeleteMatch,
  caseSensitive,
  wholeWord,
  useRegex,
  includePattern,
  excludePattern,
  hasActiveFilters,
  showRegexMisuseHint,
  loading,
  replacing,
  isResultStale,
  groupedCount,
  activeMatchIndex,
  searchInputRef,
  replaceInputRef,
  onSubmit,
  onToggleReplace,
  onQueryChange,
  onClearQuery,
  onSearchKeyDown,
  onReplaceQueryChange,
  onClearReplaceQuery,
  onToggleAstDeleteMatch,
  onRequestReplaceAll,
  onSwitchToRegex,
  onAstLanguageChange,
  onToggleCase,
  onToggleWholeWord,
  onToggleRegex,
  onToggleFilters,
  onApplyAstPreset,
  onIncludeChange,
  onExcludeChange,
}: WorkspaceSearchFormProps) {
  const { t } = usePluginI18n();

  return (
    <form className="ce-search-form" onSubmit={onSubmit}>
      <div className="ce-search-row">
        <HostTooltip content={t('search.toggleReplace')}>
          <button
            type="button"
            className="ce-icon-btn ce-search-toggle-replace"
            aria-expanded={showReplace}
            aria-label={t('search.toggleReplace')}
            onClick={onToggleReplace}
          >
            {showReplace ? (
              <ChevronDown size={13} aria-hidden="true" />
            ) : (
              <ChevronRight size={13} aria-hidden="true" />
            )}
          </button>
        </HostTooltip>
        <ClearableCodeInput
          inputRef={searchInputRef}
          className="ce-input ce-input--search"
          value={query}
          placeholder={isAstEngine ? t('search.astPlaceholder') : t('search.placeholder')}
          ariaLabel={isAstEngine ? t('search.astPlaceholder') : t('search.placeholder')}
          ariaActiveDescendant={
            activeMatchIndex >= 0 ? `ce-search-match-${activeMatchIndex}` : undefined
          }
          onChange={onQueryChange}
          onClear={onClearQuery}
          onKeyDown={onSearchKeyDown}
        />
      </div>

      {showReplace && (
        <div className="ce-search-row ce-search-row--replace">
          <ClearableCodeInput
            inputRef={replaceInputRef}
            className="ce-input ce-input--replace"
            value={astDeleteMatch && isAstEngine ? '' : replaceQuery}
            disabled={isAstEngine && astDeleteMatch}
            placeholder={
              isAstEngine
                ? astDeleteMatch
                  ? t('search.astDeleteNode')
                  : t('search.astReplacePlaceholder')
                : t('search.replacePlaceholder')
            }
            ariaLabel={
              isAstEngine ? t('search.astReplacePlaceholder') : t('search.replacePlaceholder')
            }
            onChange={onReplaceQueryChange}
            onClear={onClearReplaceQuery}
          />
          {isAstEngine && (
            <HostTooltip content={t('search.astDeleteNodeTitle')}>
              <button
                type="button"
                className="ce-btn ce-btn-outline ce-search-delete-node-btn"
                data-active={astDeleteMatch}
                aria-pressed={astDeleteMatch}
                aria-label={t('search.astDeleteNode')}
                onClick={onToggleAstDeleteMatch}
              >
                <Eraser size={12} aria-hidden="true" />
              </button>
            </HostTooltip>
          )}
          <HostTooltip
            content={isResultStale ? t('search.replaceStaleTitle') : t('search.replaceAllTitle')}
          >
            <button
              type="button"
              className="ce-btn ce-btn-primary ce-search-replace-all-btn"
              disabled={
                replacing || loading || groupedCount === 0 || !query.trim() || isResultStale
              }
              onClick={onRequestReplaceAll}
              aria-label={t('search.replaceAll')}
            >
              <ArrowUpDown size={12} aria-hidden="true" />
              <span className="ce-replace-all-label">{t('search.replaceAll')}</span>
            </button>
          </HostTooltip>
        </div>
      )}

      {showRegexMisuseHint && <AstRegexMisuseHint onSwitchToRegex={onSwitchToRegex} />}

      <div className="ce-search-controls">
        <div className="ce-search-flags">
          {isAstEngine ? (
            <AstLanguagePicker
              language={astLanguage}
              isAuto={astLanguageAuto}
              onChange={onAstLanguageChange}
            />
          ) : (
            <TextSearchFlags
              caseSensitive={caseSensitive}
              wholeWord={wholeWord}
              useRegex={useRegex}
              onToggleCase={onToggleCase}
              onToggleWholeWord={onToggleWholeWord}
              onToggleRegex={onToggleRegex}
            />
          )}
          <HostTooltip content={t('search.toggleFilters')}>
            <button
              type="button"
              className="ce-icon-btn ce-search-toolbar-icon-btn"
              data-active={showFilters || hasActiveFilters}
              aria-expanded={showFilters}
              aria-label={t('search.toggleFilters')}
              onClick={onToggleFilters}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
            </button>
          </HostTooltip>
        </div>
        <div className="ce-search-toolbar-right">
          {isAstEngine && (
            <AstTemplatesPopoverButton
              language={astLanguage}
              currentQuery={query}
              onApplyPreset={onApplyAstPreset}
            />
          )}
          <HostTooltip content={loading ? t('search.searching') : t('search.rerunSearch')}>
            <button
              type="submit"
              className="ce-icon-btn ce-search-toolbar-icon-btn"
              disabled={loading || replacing || !query.trim()}
              aria-label={loading ? t('search.searching') : t('search.rerunSearch')}
            >
              <RefreshCw size={13} className={loading ? 'ce-spin' : undefined} aria-hidden="true" />
            </button>
          </HostTooltip>
        </div>
      </div>

      {showFilters && (
        <SearchFilterDrawer
          includePattern={includePattern}
          excludePattern={excludePattern}
          onIncludeChange={onIncludeChange}
          onExcludeChange={onExcludeChange}
        />
      )}
    </form>
  );
}
