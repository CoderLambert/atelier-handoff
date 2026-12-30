/**
 * @file ExtensionsSidebar 的顶部标题栏、作用域切换、搜索框与筛选标签条。
 * @implementation 从 ExtensionsSidebar.tsx 拆分头部与筛选控制区，保持键盘左右/Home/End 标签导航与 Tooltip 语义一致。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type { KeyboardEvent } from 'react';
import type { EditorExtensionScope } from '@atelier/plugin-sdk';
import { FILTER_TABS, type ExtensionFilterTab } from '../extensions/model';
import { HostTooltip } from '../host-ui-registry';
import type { PluginMessageKey } from '../i18n';

export interface ExtensionsControlsProps {
  readonly enabledCount: number;
  readonly totalCount: number;
  readonly projectId: string | null;
  readonly scope: EditorExtensionScope;
  readonly query: string;
  readonly filterTab: ExtensionFilterTab;
  readonly canOpenSnippetStudio: boolean;
  readonly canAddCustomLsp: boolean;
  readonly onOpenSnippetStudio: () => void;
  readonly onAddCustomLsp: () => void;
  readonly onRefresh: () => void;
  readonly onScopeChange: (scope: EditorExtensionScope) => void;
  readonly onQueryChange: (query: string) => void;
  readonly onFilterTabChange: (tab: ExtensionFilterTab) => void;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function ExtensionsControls({
  enabledCount,
  totalCount,
  projectId,
  scope,
  query,
  filterTab,
  canOpenSnippetStudio,
  canAddCustomLsp,
  onOpenSnippetStudio,
  onAddCustomLsp,
  onRefresh,
  onScopeChange,
  onQueryChange,
  onFilterTabChange,
  t,
}: ExtensionsControlsProps) {
  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = idx;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % FILTER_TABS.length;
    else if (event.key === 'ArrowLeft')
      nextIdx = (idx - 1 + FILTER_TABS.length) % FILTER_TABS.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = FILTER_TABS.length - 1;
    else return;
    event.preventDefault();
    const target = FILTER_TABS[nextIdx];
    if (target) onFilterTabChange(target.id);
  };

  return (
    <>
      <div className="ce-ext-header">
        <div className="ce-ext-title-row">
          <span className="ce-ext-title">{t('extensions.title')}</span>
          <span className="ce-ext-count">
            {t('extensions.enabledCount', { enabled: enabledCount, total: totalCount })}
          </span>
        </div>
        <div className="ce-ext-header-actions">
          {canOpenSnippetStudio && (
            <HostTooltip content={t('extensions.openSnippetStudio')}>
              <button
                type="button"
                className="ce-btn ce-btn-outline ce-ext-add-btn"
                aria-label={t('extensions.openSnippetStudio')}
                onClick={onOpenSnippetStudio}
              >
                {t('extensions.snippetsBtn')}
              </button>
            </HostTooltip>
          )}
          {canAddCustomLsp && (
            <HostTooltip content={t('extensions.addCustomLsp')}>
              <button
                type="button"
                className="ce-btn ce-btn-outline ce-ext-add-btn"
                onClick={onAddCustomLsp}
              >
                + LSP
              </button>
            </HostTooltip>
          )}
          <HostTooltip content={t('extensions.refresh')}>
            <button
              type="button"
              className="ce-icon-btn"
              aria-label={t('extensions.refresh')}
              onClick={onRefresh}
            >
              ↻
            </button>
          </HostTooltip>
        </div>
      </div>

      <div className="ce-ext-controls">
        <div className="ce-ext-scope-bar" role="radiogroup" aria-label={t('extensions.scopeLabel')}>
          <button
            type="button"
            role="radio"
            aria-checked={scope === 'global'}
            className="ce-ext-scope-btn"
            data-active={scope === 'global'}
            onClick={() => onScopeChange('global')}
          >
            {t('extensions.scopeGlobal')}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={scope === 'project'}
            className="ce-ext-scope-btn"
            data-active={scope === 'project'}
            disabled={!projectId}
            onClick={() => onScopeChange('project')}
          >
            {t('extensions.scopeProject')}
          </button>
        </div>

        <div className="ce-ext-search-wrap">
          <input
            type="text"
            className="ce-input ce-ext-search-input"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={t('extensions.searchPlaceholder')}
            aria-label={t('extensions.searchAria')}
          />
          {query && (
            <HostTooltip content={t('extensions.clearFilter')}>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm ce-ext-search-clear"
                aria-label={t('extensions.clearFilter')}
                onClick={() => onQueryChange('')}
              >
                ×
              </button>
            </HostTooltip>
          )}
        </div>

        <div className="ce-ext-tabs" role="tablist" aria-label={t('extensions.filterAria')}>
          {FILTER_TABS.map((tab, idx) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className="ce-ext-tab"
                data-active={active}
                onClick={() => onFilterTabChange(tab.id)}
                onKeyDown={(ev) => handleTabKeyDown(ev, idx)}
              >
                {t(tab.labelKey)}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
