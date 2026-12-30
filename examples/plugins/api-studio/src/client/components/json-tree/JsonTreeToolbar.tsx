/**
 * @file JSON 树形查看器工具栏与内联搜索栏子组件。
 * @implementation 渲染 Pretty/Raw 切换、全部展开/折叠按钮、搜索开关及带匹配计数的搜索跳转栏。
 * @updated 2026-12-29T23:33:16-08:00
 */
import React from 'react';
import { ChevronsDownUp, ChevronsUpDown, Search, X } from 'lucide-react';
import { HostTooltip } from '../../host-tooltip.js';
import type { StudioMessageKey } from '../../i18n.js';

interface JsonTreeToolbarProps {
  t: (key: StudioMessageKey) => string;
  isJson: boolean;
  viewMode: 'pretty' | 'raw';
  searchOpen: boolean;
  searchBtnRef: React.RefObject<HTMLButtonElement | null>;
  extraToolbar?: React.ReactNode;
  onViewModeChange: (mode: 'pretty' | 'raw') => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  onToggleSearch: () => void;
}

export function JsonTreeToolbar({
  t,
  isJson,
  viewMode,
  searchOpen,
  searchBtnRef,
  extraToolbar,
  onViewModeChange,
  onExpandAll,
  onCollapseAll,
  onToggleSearch,
}: JsonTreeToolbarProps): React.ReactElement {
  return (
    <div className="as-jtv-toolbar">
      <div className="as-jtv-toolbar-left">
        {isJson && (
          <>
            <div className="as-jtv-mode-group" role="group" aria-label="View mode">
              <button
                type="button"
                className="as-jtv-btn"
                data-active={viewMode === 'pretty'}
                aria-pressed={viewMode === 'pretty'}
                onClick={() => onViewModeChange('pretty')}
              >
                {t('jsonPrettyToggle')}
              </button>
              <button
                type="button"
                className="as-jtv-btn"
                data-active={viewMode === 'raw'}
                aria-pressed={viewMode === 'raw'}
                onClick={() => onViewModeChange('raw')}
              >
                {t('jsonRawToggle')}
              </button>
            </div>
            {viewMode === 'pretty' && (
              <>
                <HostTooltip content={t('jsonExpandAll')}>
                  <button
                    type="button"
                    className="as-jtv-icon-btn"
                    onClick={onExpandAll}
                    aria-label={t('jsonExpandAll')}
                  >
                    <ChevronsUpDown size={12} aria-hidden="true" />
                  </button>
                </HostTooltip>
                <HostTooltip content={t('jsonCollapseAll')}>
                  <button
                    type="button"
                    className="as-jtv-icon-btn"
                    onClick={onCollapseAll}
                    aria-label={t('jsonCollapseAll')}
                  >
                    <ChevronsDownUp size={12} aria-hidden="true" />
                  </button>
                </HostTooltip>
              </>
            )}
          </>
        )}
        <HostTooltip content={`${t('jsonSearchPlaceholder')} (Ctrl+F)`}>
          <button
            ref={searchBtnRef}
            type="button"
            className="as-jtv-icon-btn"
            data-active={searchOpen}
            aria-expanded={searchOpen}
            onClick={onToggleSearch}
            aria-label={t('jsonSearchPlaceholder')}
          >
            <Search size={12} aria-hidden="true" />
          </button>
        </HostTooltip>
      </div>

      <div className="as-jtv-toolbar-right">{extraToolbar}</div>
    </div>
  );
}

interface JsonTreeSearchBarProps {
  t: (key: StudioMessageKey) => string;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  searchQuery: string;
  trimmedQuery: string;
  matchCount: number;
  activeMatchIdx: number;
  onSearchQueryChange: (value: string) => void;
  onStepMatch: (delta: number) => void;
  onClose: () => void;
}

export function JsonTreeSearchBar({
  t,
  searchInputRef,
  searchQuery,
  trimmedQuery,
  matchCount,
  activeMatchIdx,
  onSearchQueryChange,
  onStepMatch,
  onClose,
}: JsonTreeSearchBarProps): React.ReactElement {
  return (
    <div className="as-jtv-searchbar">
      <Search size={12} aria-hidden="true" className="as-jtv-search-icon" />
      <input
        ref={searchInputRef}
        type="text"
        className="as-jtv-search-input"
        value={searchQuery}
        onChange={(e) => onSearchQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            onStepMatch(e.shiftKey ? -1 : 1);
          }
        }}
        placeholder={t('jsonSearchPlaceholder')}
        spellCheck={false}
      />
      {trimmedQuery && (
        <span className="as-jtv-match-count as-tabular">
          {matchCount > 0
            ? `${(activeMatchIdx % matchCount) + 1}/${matchCount}`
            : t('jsonNoMatches')}
        </span>
      )}
      <button
        type="button"
        className="as-jtv-icon-btn"
        disabled={matchCount === 0}
        onClick={() => onStepMatch(-1)}
        aria-label="Previous match"
      >
        ↑
      </button>
      <button
        type="button"
        className="as-jtv-icon-btn"
        disabled={matchCount === 0}
        onClick={() => onStepMatch(1)}
        aria-label="Next match"
      >
        ↓
      </button>
      <button type="button" className="as-jtv-icon-btn" onClick={onClose} aria-label="Close search">
        <X size={12} aria-hidden="true" />
      </button>
    </div>
  );
}
