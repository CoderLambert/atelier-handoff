/**
 * @file 渲染可折叠左侧栏：搜索框（Ctrl+K / ⌘K）、筛选漏斗（Method / 已弃用）、紧凑「+」新建菜单（HTTP/GraphQL/WS/SSE/目录/集合）、纯文本彩色短 Method 目录树与底部「集合 | 历史」切换。
 * @implementation 对标 Apifox 侧栏高密度扫视体验：使用 GET/POST/DEL/PUT/PAT 纯文本彩色标识、目录接口计数、deprecated 灰色删除线样式、筛选漏斗与悬停一键批量回归。
 * @updated 2026-12-19T06:32:00-08:00
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Braces,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Filter,
  FlaskConical,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  Layers,
  Play,
  PlugZap,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { ApiEndpoint, HttpMethod } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../store.js';
import type { HostUiKit } from './ui-types.js';

interface SidebarProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  focusSearchSeq?: number;
}

type DeprecatedFilter = 'all' | 'only' | 'hide';

const FILTER_METHODS: ReadonlyArray<HttpMethod> = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}

export function formatShortMethod(method: HttpMethod): string {
  switch (method) {
    case 'DELETE':
      return 'DEL';
    case 'PATCH':
      return 'PAT';
    case 'OPTIONS':
      return 'OPT';
    default:
      return method;
  }
}

export function Sidebar({
  store,
  actions,
  ui,
  t,
  focusSearchSeq = 0,
}: SidebarProps): React.ReactElement | null {
  const { Button } = ui;
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<HttpMethod | 'ALL'>('ALL');
  const [deprecatedFilter, setDeprecatedFilter] = useState<DeprecatedFilter>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [inlinePrompt, setInlinePrompt] = useState<null | { kind: 'folder' | 'collection'; value: string }>(null);
  const [collapsedCols, setCollapsedCols] = useState<Record<string, boolean>>({});
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [expandedCaseEndpoints, setExpandedCaseEndpoints] = useState<Record<string, boolean>>({});

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const filterWrapRef = useRef<HTMLDivElement | null>(null);
  const filterTriggerRef = useRef<HTMLButtonElement | null>(null);
  const createWrapRef = useRef<HTMLDivElement | null>(null);
  const createTriggerRef = useRef<HTMLButtonElement | null>(null);
  const lastHandledSeqRef = useRef(0);

  useEffect(() => {
    if (
      focusSearchSeq > 0 &&
      focusSearchSeq !== lastHandledSeqRef.current &&
      !store.sidebarCollapsed
    ) {
      lastHandledSeqRef.current = focusSearchSeq;
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }
  }, [focusSearchSeq, store.sidebarCollapsed]);

  useEffect(() => {
    if (!filterOpen && !createMenuOpen) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (filterOpen && filterWrapRef.current && !filterWrapRef.current.contains(target)) {
        setFilterOpen(false);
      }
      if (createMenuOpen && createWrapRef.current && !createWrapRef.current.contains(target)) {
        setCreateMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (filterOpen) {
          setFilterOpen(false);
          filterTriggerRef.current?.focus();
        }
        if (createMenuOpen) {
          setCreateMenuOpen(false);
          createTriggerRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [filterOpen, createMenuOpen]);

  if (store.sidebarCollapsed) return null;

  const shortcutLabel = isMacPlatform() ? '⌘K' : 'Ctrl+K';
  const activeTab = store.tabs.find((tab) => tab.tabId === store.activeTabId);
  const activeEndpointId = activeTab?.endpoint.id ?? null;
  const activeCaseId = activeTab?.activeCaseId ?? null;

  const renderEndpointNode = (colId: string, ep: ApiEndpoint) => {
    const isDep = Boolean(ep.docMeta?.deprecated);
    const cases = ep.cases ?? [];
    const hasCases = cases.length > 0;
    const casesExpanded = Boolean(expandedCaseEndpoints[ep.id]);
    return (
      <div key={ep.id} className="as-tree-ep-wrap">
        <div className="as-tree-ep-row">
          <button
            type="button"
            className="as-tree-row as-tree-item-btn"
            style={{ flex: 1 }}
            data-active={ep.id === activeEndpointId && !activeCaseId}
            data-deprecated={isDep}
            onClick={() => actions.openEndpointTab(colId, ep)}
          >
            <span className="as-tree-main">
              <span
                className="as-method-text"
                data-method={ep.method}
                data-deprecated={isDep}
              >
                {formatShortMethod(ep.method)}
              </span>
              <span
                className="as-tree-label"
                title={isDep ? `${ep.url} (${t('deprecatedBadge')})` : ep.url}
              >
                {ep.name}
              </span>
            </span>
          </button>
          {hasCases && (
            <button
              type="button"
              className="as-case-toggle-pill as-tabular"
              aria-expanded={casesExpanded}
              title={`${cases.length} cases`}
              onClick={() =>
                setExpandedCaseEndpoints((prev) => ({ ...prev, [ep.id]: !prev[ep.id] }))
              }
            >
              <FlaskConical size={10} aria-hidden="true" />
              <span>{cases.length}</span>
            </button>
          )}
        </div>
        {hasCases && casesExpanded && (
          <div className="as-tree-cases-list">
            {cases.map((tc) => (
              <div key={tc.id} className="as-tree-case-row">
                <button
                  type="button"
                  className="as-tree-row as-tree-item-btn as-tree-case-btn"
                  data-active={ep.id === activeEndpointId && activeCaseId === tc.id}
                  onClick={() => actions.openEndpointCaseTab(colId, ep, tc)}
                >
                  <FlaskConical size={11} aria-hidden="true" className="as-case-icon" />
                  <span className="as-tree-label">{tc.name}</span>
                </button>
                <button
                  type="button"
                  className="as-hover-run"
                  title={t('caseDeleteAria')}
                  aria-label={`${t('caseDeleteAria')} ${tc.name}`}
                  onClick={() => void actions.deleteEndpointCase(colId, ep.id, tc.id)}
                >
                  <X size={10} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };
  const targetCollectionId = activeTab?.collectionId ?? store.collections[0]?.id ?? null;

  const keyword = search.trim().toLowerCase();
  const hasActiveFilter = methodFilter !== 'ALL' || deprecatedFilter !== 'all';

  const matchesFilters = (ep: ApiEndpoint): boolean => {
    if (methodFilter !== 'ALL' && ep.method !== methodFilter) return false;
    const isDep = Boolean(ep.docMeta?.deprecated);
    if (deprecatedFilter === 'only' && !isDep) return false;
    if (deprecatedFilter === 'hide' && isDep) return false;
    if (!keyword) return true;
    return (
      ep.name.toLowerCase().includes(keyword) ||
      ep.url.toLowerCase().includes(keyword) ||
      ep.method.toLowerCase().includes(keyword) ||
      (ep.docMeta?.tags ?? []).some((tag) => tag.toLowerCase().includes(keyword))
    );
  };

  const resetAllFilters = () => {
    setSearch('');
    setMethodFilter('ALL');
    setDeprecatedFilter('all');
  };

  const handleCreateHttp = () => {
    setCreateMenuOpen(false);
    if (targetCollectionId) {
      void actions.createNewEndpointInCollection(targetCollectionId, null);
    } else {
      actions.openScratchTab({ name: t('unsavedRequest') });
    }
  };

  const handleCreateGraphql = () => {
    setCreateMenuOpen(false);
    const preset: Partial<ApiEndpoint> = {
      name: 'GraphQL Query',
      method: 'POST',
      url: '{{baseUrl}}/graphql',
      body: {
        mode: 'graphql',
        content: '',
        graphql: { query: 'query {\n  __typename\n}', variables: '{}' },
      },
    };
    if (targetCollectionId) {
      void actions.createNewEndpointInCollection(targetCollectionId, null, preset);
    } else {
      actions.openScratchTab(preset);
    }
  };

  const handleSubmitInlinePrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlinePrompt) return;
    const name = inlinePrompt.value.trim();
    if (!name) {
      setInlinePrompt(null);
      return;
    }
    if (inlinePrompt.kind === 'collection') {
      await actions.createNewCollection(name);
    } else if (targetCollectionId) {
      await actions.createNewFolder(targetCollectionId, name);
    } else {
      await actions.createNewCollection(name);
    }
    setInlinePrompt(null);
  };

  return (
    <aside className="as-sidebar" aria-label="API Collections & History">
      <div className="as-sidebar-search">
        <div className="as-sidebar-search-wrap">
          <Search size={12} className="as-sidebar-search-icon" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            spellCheck={false}
            value={search}
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchPlaceholder')}
            className="as-sidebar-search-input"
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearch('');
                e.currentTarget.blur();
              }
            }}
          />
          {search ? (
            <button
              type="button"
              className="as-search-clear-btn"
              aria-label={t('clearSearch')}
              title={t('clearSearch')}
              onClick={() => {
                setSearch('');
                searchInputRef.current?.focus();
              }}
            >
              <X size={11} aria-hidden="true" />
            </button>
          ) : (
            <kbd className="as-kbd-hint" aria-hidden="true">
              {shortcutLabel}
            </kbd>
          )}
        </div>

        {/* Filter Funnel Popover */}
        <div className="as-dropdown-wrap" ref={filterWrapRef}>
          <button
            ref={filterTriggerRef}
            type="button"
            className="as-sidebar-tool-btn"
            data-active={hasActiveFilter}
            aria-expanded={filterOpen}
            aria-label={t('sidebarFilterBtn')}
            title={t('sidebarFilterBtn')}
            onClick={() => setFilterOpen((v) => !v)}
          >
            <Filter size={12} aria-hidden="true" />
            {hasActiveFilter && <span className="as-filter-dot" aria-hidden="true" />}
          </button>

          {filterOpen && (
            <div className="as-filter-popover" role="dialog" aria-label={t('sidebarFilterBtn')}>
              <div className="as-filter-section">
                <div className="as-filter-title">{t('sidebarFilterMethod')}</div>
                <div className="as-filter-pills">
                  <button
                    type="button"
                    className="as-filter-pill"
                    data-active={methodFilter === 'ALL'}
                    onClick={() => setMethodFilter('ALL')}
                  >
                    {t('sidebarFilterAll')}
                  </button>
                  {FILTER_METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className="as-filter-pill"
                      data-active={methodFilter === m}
                      onClick={() => setMethodFilter(m)}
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
                      onClick={() => setDeprecatedFilter(val)}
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
                    setMethodFilter('ALL');
                    setDeprecatedFilter('all');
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
          <button
            ref={createTriggerRef}
            type="button"
            className="as-sidebar-create-btn"
            aria-expanded={createMenuOpen}
            aria-haspopup="menu"
            aria-label={t('newBtn')}
            title={t('newBtn')}
            onClick={() => setCreateMenuOpen((v) => !v)}
          >
            <Plus size={13} aria-hidden="true" />
          </button>

          {createMenuOpen && (
            <div className="as-dropdown-menu as-create-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={handleCreateHttp}
              >
                <Globe size={13} aria-hidden="true" />
                <span>{t('createMenuHttp')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={handleCreateGraphql}
              >
                <Braces size={13} aria-hidden="true" />
                <span>{t('createMenuGraphql')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => {
                  setCreateMenuOpen(false);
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
                  setCreateMenuOpen(false);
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
                    setCreateMenuOpen(false);
                    setInlinePrompt({ kind: 'folder', value: '' });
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
                  setCreateMenuOpen(false);
                  setInlinePrompt({ kind: 'collection', value: '' });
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
        <form className="as-sidebar-inline-prompt" onSubmit={(e) => void handleSubmitInlinePrompt(e)}>
          <input
            type="text"
            autoFocus
            className="as-sidebar-search-input"
            value={inlinePrompt.value}
            placeholder={
              inlinePrompt.kind === 'folder' ? t('newFolderPrompt') : t('newCollectionPrompt')
            }
            onChange={(e) => setInlinePrompt({ ...inlinePrompt, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setInlinePrompt(null);
            }}
          />
          <button type="submit" className="as-icon-btn" style={{ height: 24, padding: '0 7px' }}>
            OK
          </button>
          <button
            type="button"
            className="as-icon-btn"
            style={{ height: 24, padding: '0 5px' }}
            onClick={() => setInlinePrompt(null)}
            aria-label={t('close')}
          >
            <X size={11} />
          </button>
        </form>
      )}

      <div className="as-sidebar-list">
        {store.sidebarMode === 'collections' ? (
          store.collections.length === 0 ? (
            <div className="as-sidebar-empty">
              <p className="as-sidebar-empty-text">{t('emptyCollections')}</p>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => actions.setActiveModal('import-spec')}
              >
                <Plus size={11} aria-hidden="true" />
                <span>{t('importBtn')}</span>
              </Button>
            </div>
          ) : (keyword || hasActiveFilter) &&
            !store.collections.some((c) => c.endpoints.some(matchesFilters)) ? (
            <div className="as-sidebar-empty">
              <p className="as-sidebar-empty-text">{t('noMatchingEndpoints')}</p>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  resetAllFilters();
                  searchInputRef.current?.focus();
                }}
              >
                <span>{t('sidebarFilterReset')}</span>
              </Button>
            </div>
          ) : (
            store.collections.map((col) => {
              const colCollapsed = Boolean(collapsedCols[col.id]);
              const visibleEndpoints = col.endpoints.filter(matchesFilters);
              if ((keyword || hasActiveFilter) && visibleEndpoints.length === 0) return null;

              const rootEndpoints = visibleEndpoints.filter((ep) => !ep.folderId);

              return (
                <div key={col.id} style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <div className="as-tree-row">
                    <button
                      type="button"
                      className="as-tree-toggle"
                      aria-expanded={!colCollapsed}
                      onClick={() =>
                        setCollapsedCols((prev) => ({ ...prev, [col.id]: !prev[col.id] }))
                      }
                    >
                      {colCollapsed ? (
                        <ChevronRight size={12} aria-hidden="true" />
                      ) : (
                        <ChevronDown size={12} aria-hidden="true" />
                      )}
                      <span className="as-tree-label" style={{ fontWeight: 600 }}>
                        {col.name}
                      </span>
                      <span className="as-tree-count as-tabular">
                        ({visibleEndpoints.length})
                      </span>
                    </button>
                    <button
                      type="button"
                      className="as-hover-run"
                      title={t('exportCollection')}
                      aria-label={`${t('exportCollection')} ${col.name}`}
                      onClick={() => {
                        actions.openExportCollectionModal(col.id);
                      }}
                    >
                      <Download size={11} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="as-hover-run"
                      title={t('runCollection')}
                      aria-label={`${t('runCollection')} ${col.name}`}
                      onClick={() => {
                        void actions.runCollectionStream(col.id, null);
                      }}
                    >
                      <Play size={11} aria-hidden="true" />
                    </button>
                  </div>

                  {!colCollapsed && (
                    <div style={{ paddingLeft: 10, display: 'flex', flexDirection: 'column', gap: 1 }}>
                      {col.folders.map((folder) => {
                        const folderEndpoints = visibleEndpoints.filter(
                          (ep) => ep.folderId === folder.id,
                        );
                        const totalInFolder = col.endpoints.filter(
                          (ep) => ep.folderId === folder.id,
                        ).length;
                        if ((keyword || hasActiveFilter) && folderEndpoints.length === 0) return null;
                        const fldCollapsed = Boolean(collapsedFolders[folder.id]);

                        return (
                          <div key={folder.id}>
                            <div className="as-tree-row">
                              <button
                                type="button"
                                className="as-tree-toggle"
                                aria-expanded={!fldCollapsed}
                                onClick={() =>
                                  setCollapsedFolders((prev) => ({
                                    ...prev,
                                    [folder.id]: !prev[folder.id],
                                  }))
                                }
                              >
                                {fldCollapsed ? (
                                  <Folder size={12} aria-hidden="true" />
                                ) : (
                                  <FolderOpen size={12} aria-hidden="true" />
                                )}
                                <span className="as-tree-label">{folder.name}</span>
                                <span className="as-tree-count as-tabular">
                                  ({keyword || hasActiveFilter ? folderEndpoints.length : totalInFolder})
                                </span>
                              </button>
                              <button
                                type="button"
                                className="as-hover-run"
                                title={t('runFolder')}
                                aria-label={`${t('runFolder')} ${folder.name}`}
                                onClick={() => {
                                  void actions.runCollectionStream(col.id, folder.id);
                                }}
                              >
                                <Play size={11} aria-hidden="true" />
                              </button>
                            </div>

                            {!fldCollapsed && (
                              <div style={{ paddingLeft: 12 }}>
                                {folderEndpoints.map((ep) => renderEndpointNode(col.id, ep))}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {rootEndpoints.map((ep) => renderEndpointNode(col.id, ep))}
                    </div>
                  )}
                </div>
              );
            })
          )
        ) : store.history.length === 0 ? (
          <div style={{ padding: '16px 8px', color: 'var(--ui-muted-foreground)', fontSize: 11.5 }}>
            {t('emptyHistory')}
          </div>
        ) : (() => {
          const filteredHistory = store.history.filter(
            (h) =>
              (methodFilter === 'ALL' || h.method === methodFilter) &&
              (!keyword ||
                h.url.toLowerCase().includes(keyword) ||
                (h.endpointName ?? '').toLowerCase().includes(keyword)),
          );
          if ((keyword || methodFilter !== 'ALL') && filteredHistory.length === 0) {
            return (
              <div className="as-sidebar-empty">
                <p className="as-sidebar-empty-text">{t('noMatchingEndpoints')}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    resetAllFilters();
                    searchInputRef.current?.focus();
                  }}
                >
                  <span>{t('sidebarFilterReset')}</span>
                </Button>
              </div>
            );
          }
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end', paddingBottom: 2 }}>
                <button
                  type="button"
                  className="as-icon-btn"
                  onClick={() => void actions.clearHistory()}
                  title={t('clearHistory')}
                >
                  <Trash2 size={11} aria-hidden="true" />
                  <span>{t('clearHistory')}</span>
                </button>
              </div>
              {filteredHistory.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="as-tree-row as-tree-item-btn"
                  onClick={() =>
                    actions.openScratchTab({
                      name: item.endpointName || `${item.method} ${item.url}`,
                      method: item.requestSnapshot.method,
                      url: item.requestSnapshot.url,
                      headers: item.requestSnapshot.headers,
                      ...(item.requestSnapshot.pathParams
                        ? { pathParams: item.requestSnapshot.pathParams }
                        : {}),
                      params: item.requestSnapshot.params,
                      body: item.requestSnapshot.body,
                    })
                  }
                >
                  <span className="as-tree-main">
                    <span className="as-method-text" data-method={item.method}>
                      {formatShortMethod(item.method)}
                    </span>
                    <span className="as-tree-label" title={item.url}>
                      {item.endpointName || item.url}
                    </span>
                  </span>
                  <span
                    style={{
                      fontSize: 10.5,
                      fontFamily: 'var(--font-mono, monospace)',
                      fontVariantNumeric: 'tabular-nums',
                      color: item.ok
                        ? 'var(--ui-success, #15803d)'
                        : 'var(--ui-destructive, #b91c1c)',
                      flexShrink: 0,
                    }}
                  >
                    {item.status ?? 'ERR'}
                  </span>
                </button>
              ))}
            </div>
          );
        })()}
      </div>

      <div className="as-sidebar-footer">
        <div
          className="as-segmented"
          role="tablist"
          aria-label="Sidebar View"
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
              e.preventDefault();
              const nextMode =
                e.key === 'Home'
                  ? 'collections'
                  : e.key === 'End'
                    ? 'history'
                    : store.sidebarMode === 'collections'
                      ? 'history'
                      : 'collections';
              actions.setSidebarMode(nextMode);
              const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
              tabs[nextMode === 'collections' ? 0 : 1]?.focus();
            }
          }}
        >
          <button
            type="button"
            role="tab"
            tabIndex={store.sidebarMode === 'collections' ? 0 : -1}
            aria-selected={store.sidebarMode === 'collections'}
            className="as-segmented-btn"
            data-active={store.sidebarMode === 'collections'}
            onClick={() => actions.setSidebarMode('collections')}
          >
            <Layers size={11} aria-hidden="true" />
            <span>{t('collections')}</span>
          </button>
          <button
            type="button"
            role="tab"
            tabIndex={store.sidebarMode === 'history' ? 0 : -1}
            aria-selected={store.sidebarMode === 'history'}
            className="as-segmented-btn"
            data-active={store.sidebarMode === 'history'}
            onClick={() => actions.setSidebarMode('history')}
          >
            <Clock size={11} aria-hidden="true" />
            <span>{t('history')}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
