/**
 * @file ExtensionsSidebar 的顶部标题栏、收拢式「+」管理菜单、作用域切换、搜索框与筛选标签条。
 * @implementation 将低频入口（代码片段工作台、自定义 LSP）收拢至顶部克制的「+」图标下拉菜单，释放标题栏呼吸感；保留完整键盘导航、Esc 关闭与焦点恢复。
 * @updated 2026-12-30T02:18:00-08:00
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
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
  const [menuOpen, setMenuOpen] = useState(false);
  const menuAnchorRef = useRef<HTMLDivElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasQuickActions = canOpenSnippetStudio || canAddCustomLsp;

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && menuAnchorRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        menuTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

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
    if (target) {
      onFilterTabChange(target.id);
      tabRefs.current[nextIdx]?.focus();
    }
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
          {hasQuickActions && (
            <div className="ce-ext-menu-anchor" ref={menuAnchorRef}>
              <HostTooltip content={t('extensions.moreActions')}>
                <button
                  ref={menuTriggerRef}
                  type="button"
                  className="ce-icon-btn"
                  aria-label={t('extensions.moreActions')}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  data-active={menuOpen || undefined}
                  onClick={() => setMenuOpen((prev) => !prev)}
                >
                  +
                </button>
              </HostTooltip>
              {menuOpen && (
                <div className="ce-ext-menu" role="menu" aria-label={t('extensions.moreActions')}>
                  {canOpenSnippetStudio && (
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-ext-menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenSnippetStudio();
                      }}
                    >
                      <span className="ce-ext-menu-item-title">
                        {t('extensions.openSnippetStudio')}
                      </span>
                      <span className="ce-ext-menu-item-desc">
                        {t('extensions.openSnippetStudioDesc')}
                      </span>
                    </button>
                  )}
                  {canAddCustomLsp && (
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-ext-menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onAddCustomLsp();
                      }}
                    >
                      <span className="ce-ext-menu-item-title">{t('extensions.addCustomLsp')}</span>
                      <span className="ce-ext-menu-item-desc">
                        {t('extensions.addCustomLspDesc')}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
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
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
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
