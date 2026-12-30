/**
 * @file 侧栏顶部工具栏组件：搜索框、Method/弃用筛选漏斗浮层、新建菜单与内联命名输入框。
 * @implementation 从 Sidebar.tsx 拆分的单一职责子组件，保持原有类名、快捷键提示、ARIA 语义与事件处理等价。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React from 'react';
import {
  Activity,
  Box,
  Braces,
  Filter,
  FolderPlus,
  Globe,
  Layers,
  PlugZap,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { SidebarDeprecatedFilter } from '../../../shared/sidebar-virtual.js';
import type { HttpMethod } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../../store.js';
import { HostTooltip } from '../../host-tooltip.js';

const FILTER_METHODS: ReadonlyArray<HttpMethod> = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export interface SidebarInlinePrompt {
  kind: 'folder' | 'collection' | 'schema';
  value: string;
}

interface SidebarToolbarProps {
  sidebarMode: ApiStudioStoreState['sidebarMode'];
  search: string;
  shortcutLabel: string;
  methodFilter: HttpMethod | 'ALL';
  deprecatedFilter: SidebarDeprecatedFilter;
  hasActiveFilter: boolean;
  filterOpen: boolean;
  createMenuOpen: boolean;
  targetCollectionId: string | null;
  inlinePrompt: SidebarInlinePrompt | null;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  filterWrapRef: React.RefObject<HTMLDivElement | null>;
  filterTriggerRef: React.RefObject<HTMLButtonElement | null>;
  createWrapRef: React.RefObject<HTMLDivElement | null>;
  createTriggerRef: React.RefObject<HTMLButtonElement | null>;
  actions: ApiStudioStoreController['actions'];
  t: (key: StudioMessageKey) => string;
  formatShortMethod: (method: HttpMethod) => string;
  onSearchChange: (val: string) => void;
  onToggleFilterOpen: () => void;
  onToggleCreateMenuOpen: () => void;
  onCloseCreateMenu: () => void;
  onSetMethodFilter: (m: HttpMethod | 'ALL') => void;
  onSetDeprecatedFilter: (d: SidebarDeprecatedFilter) => void;
  onCreateHttp: () => void;
  onCreateGraphql: () => void;
  onSetInlinePrompt: (next: SidebarInlinePrompt | null) => void;
  onSubmitInlinePrompt: (e: React.FormEvent) => void;
}

export function SidebarToolbar({
  sidebarMode,
  search,
  shortcutLabel,
  methodFilter,
  deprecatedFilter,
  hasActiveFilter,
  filterOpen,
  createMenuOpen,
  targetCollectionId,
  inlinePrompt,
  searchInputRef,
  filterWrapRef,
  filterTriggerRef,
  createWrapRef,
  createTriggerRef,
  actions,
  t,
  formatShortMethod,
  onSearchChange,
  onToggleFilterOpen,
  onToggleCreateMenuOpen,
  onCloseCreateMenu,
  onSetMethodFilter,
  onSetDeprecatedFilter,
  onCreateHttp,
  onCreateGraphql,
  onSetInlinePrompt,
  onSubmitInlinePrompt,
}: SidebarToolbarProps): React.ReactElement {
  return (
    <>
      <div className="as-sidebar-search">
        <div className="as-sidebar-search-wrap">
          <Search size={12} className="as-sidebar-search-icon" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            spellCheck={false}
            value={search}
            placeholder={
              sidebarMode === 'schemas' ? t('searchSchemasPlaceholder') : t('searchPlaceholder')
            }
            aria-label={
              sidebarMode === 'schemas' ? t('searchSchemasPlaceholder') : t('searchPlaceholder')
            }
            className="as-sidebar-search-input"
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onSearchChange('');
                e.currentTarget.blur();
              }
            }}
          />
          {search ? (
            <HostTooltip content={t('clearSearch')}>
              <button
                type="button"
                className="as-search-clear-btn"
                aria-label={t('clearSearch')}
                onClick={() => {
                  onSearchChange('');
                  searchInputRef.current?.focus();
                }}
              >
                <X size={11} aria-hidden="true" />
              </button>
            </HostTooltip>
          ) : (
            <kbd className="as-kbd-hint" aria-hidden="true">
              {shortcutLabel}
            </kbd>
          )}
        </div>

        {/* Filter Funnel Popover */}
        <div className="as-dropdown-wrap" ref={filterWrapRef}>
          <HostTooltip content={t('sidebarFilterBtn')}>
            <button
              ref={filterTriggerRef}
              type="button"
              className="as-sidebar-tool-btn"
              data-active={hasActiveFilter}
              aria-expanded={filterOpen}
              aria-label={t('sidebarFilterBtn')}
              onClick={onToggleFilterOpen}
            >
              <Filter size={12} aria-hidden="true" />
              {hasActiveFilter && <span className="as-filter-dot" aria-hidden="true" />}
            </button>
          </HostTooltip>

          {filterOpen && (
            <div className="as-filter-popover" role="dialog" aria-label={t('sidebarFilterBtn')}>
              <div className="as-filter-section">
                <div className="as-filter-title">{t('sidebarFilterMethod')}</div>
                <div className="as-filter-pills">
                  <button
                    type="button"
                    className="as-filter-pill"
                    data-active={methodFilter === 'ALL'}
                    onClick={() => onSetMethodFilter('ALL')}
                  >
                    {t('sidebarFilterAll')}
                  </button>
                  {FILTER_METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className="as-filter-pill"
                      data-active={methodFilter === m}
                      onClick={() => onSetMethodFilter(m)}
                    >
                      {formatShortMethod(m)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="as-filter-section">
                <div className="as-filter-title">{t('sidebarFilterDeprecated')}</div>
                <div className="as-filter-pills">
                  {(
                    [
                      ['all', t('sidebarFilterDepAll')],
                      ['only', t('sidebarFilterDepOnly')],
                      ['hide', t('sidebarFilterDepHide')],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className="as-filter-pill"
                      data-active={deprecatedFilter === val}
                      onClick={() => onSetDeprecatedFilter(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {hasActiveFilter && (
                <button
                  type="button"
                  className="as-filter-reset-btn"
                  onClick={() => {
                    onSetMethodFilter('ALL');
                    onSetDeprecatedFilter('all');
                  }}
                >
                  {t('sidebarFilterReset')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Compact "+" Create Menu */}
        <div className="as-dropdown-wrap" ref={createWrapRef}>
          <HostTooltip content={t('newBtn')}>
            <button
              ref={createTriggerRef}
              type="button"
              className="as-sidebar-create-btn"
              aria-expanded={createMenuOpen}
              aria-haspopup="menu"
              aria-label={t('newBtn')}
              onClick={onToggleCreateMenuOpen}
            >
              <Plus size={13} aria-hidden="true" />
            </button>
          </HostTooltip>

          {createMenuOpen && (
            <div className="as-dropdown-menu as-create-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={onCreateHttp}
              >
                <Globe size={13} aria-hidden="true" />
                <span>{t('createMenuHttp')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={onCreateGraphql}
              >
                <Braces size={13} aria-hidden="true" />
                <span>{t('createMenuGraphql')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => {
                  onCloseCreateMenu();
                  actions.setActiveModal('ws');
                }}
              >
                <PlugZap size={13} aria-hidden="true" />
                <span>{t('createMenuWs')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => {
                  onCloseCreateMenu();
                  actions.setActiveModal('sse');
                }}
              >
                <Activity size={13} aria-hidden="true" />
                <span>{t('createMenuSse')}</span>
              </button>
              <div className="as-dropdown-sep" role="separator" />
              {targetCollectionId && (
                <button
                  type="button"
                  role="menuitem"
                  className="as-dropdown-item"
                  onClick={() => {
                    onCloseCreateMenu();
                    actions.setSidebarMode('schemas');
                    onSetInlinePrompt({ kind: 'schema', value: '' });
                  }}
                >
                  <Box size={13} aria-hidden="true" />
                  <span>{t('createNewSchemaMenu')}</span>
                </button>
              )}
              {targetCollectionId && (
                <button
                  type="button"
                  role="menuitem"
                  className="as-dropdown-item"
                  onClick={() => {
                    onCloseCreateMenu();
                    onSetInlinePrompt({ kind: 'folder', value: '' });
                  }}
                >
                  <FolderPlus size={13} aria-hidden="true" />
                  <span>{t('createMenuFolder')}</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => {
                  onCloseCreateMenu();
                  onSetInlinePrompt({ kind: 'collection', value: '' });
                }}
              >
                <Layers size={13} aria-hidden="true" />
                <span>{t('createMenuCollection')}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {inlinePrompt && (
        <form className="as-sidebar-inline-prompt" onSubmit={onSubmitInlinePrompt}>
          <input
            type="text"
            autoFocus
            className="as-sidebar-search-input"
            value={inlinePrompt.value}
            placeholder={
              inlinePrompt.kind === 'schema'
                ? t('schemaNamePlaceholder')
                : inlinePrompt.kind === 'folder'
                  ? t('newFolderPrompt')
                  : t('newCollectionPrompt')
            }
            onChange={(e) => onSetInlinePrompt({ ...inlinePrompt, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onSetInlinePrompt(null);
            }}
          />
          <button type="submit" className="as-icon-btn" style={{ height: 24, padding: '0 7px' }}>
            OK
          </button>
          <button
            type="button"
            className="as-icon-btn"
            style={{ height: 24, padding: '0 5px' }}
            onClick={() => onSetInlinePrompt(null)}
            aria-label={t('close')}
          >
            <X size={11} />
          </button>
        </form>
      )}
    </>
  );
}
