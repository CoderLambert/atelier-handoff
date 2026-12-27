/**
 * @file 渲染可折叠左侧栏：搜索框（Ctrl+K / ⌘K）、筛选漏斗（Method / 已弃用）、紧凑「+」新建菜单（HTTP/GraphQL/WS/SSE/目录/集合）、纯文本彩色短 Method 目录树与底部「集合 | 历史」切换。
 * @implementation 对标 Apifox 侧栏高密度扫视体验：使用 GET/POST/DEL/PUT/PAT 纯文本彩色标识、目录接口计数、deprecated 灰色删除线样式、筛选漏斗与悬停一键批量回归。
 * @updated 2026-12-19T09:08:00-08:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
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
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildSidebarFlatRows,
  computeVirtualWindow,
  SIDEBAR_ROW_HEIGHT,
  type SidebarDeprecatedFilter,
  type SidebarFlatRow,
} from '../../shared/sidebar-virtual.js';
import type { ApiEndpoint, HttpMethod } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../store.js';
import type { HostUiKit } from './ui-types.js';
import { SidebarHistoryPane } from './sidebar/SidebarHistoryPane.js';
import { SidebarSchemasPane } from './sidebar/SidebarSchemasPane.js';

interface SidebarProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  focusSearchSeq?: number;
}

type DeprecatedFilter = SidebarDeprecatedFilter;
const SEARCH_DEBOUNCE_MS = 120;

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
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<HttpMethod | 'ALL'>('ALL');
  const [deprecatedFilter, setDeprecatedFilter] = useState<DeprecatedFilter>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [pendingDeleteColId, setPendingDeleteColId] = useState<string | null>(null);
  const [inlinePrompt, setInlinePrompt] = useState<null | {
    kind: 'folder' | 'collection' | 'schema';
    value: string;
  }>(null);
  const [collapsedCols, setCollapsedCols] = useState<Record<string, boolean>>({});
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [expandedCaseEndpoints, setExpandedCaseEndpoints] = useState<Record<string, boolean>>({});
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(480);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const filterWrapRef = useRef<HTMLDivElement | null>(null);
  const filterTriggerRef = useRef<HTMLButtonElement | null>(null);
  const createWrapRef = useRef<HTMLDivElement | null>(null);
  const createTriggerRef = useRef<HTMLButtonElement | null>(null);
  const switcherWrapRef = useRef<HTMLDivElement | null>(null);
  const switcherTriggerRef = useRef<HTMLButtonElement | null>(null);
  const lastHandledSeqRef = useRef(0);

  useEffect(() => {
    if (!search) {
      setDebouncedSearch('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (scrollRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
    const el = listRef.current;
    if (el) {
      el.scrollTop = 0;
    }
    setScrollTop(0);
  }, [
    debouncedSearch,
    methodFilter,
    deprecatedFilter,
    store.sidebarMode,
    store.projectId,
    store.activeCollectionId,
  ]);

  useEffect(() => {
    if (store.sidebarCollapsed) return;
    const el = listRef.current;
    if (!el) return;
    const syncHeight = () => {
      if (el.clientHeight > 0) {
        setViewportHeight(el.clientHeight);
      }
    };
    syncHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, [store.sidebarCollapsed, store.sidebarMode]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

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
    if (!filterOpen && !createMenuOpen && !switcherOpen) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (filterOpen && filterWrapRef.current && !filterWrapRef.current.contains(target)) {
        setFilterOpen(false);
      }
      if (createMenuOpen && createWrapRef.current && !createWrapRef.current.contains(target)) {
        setCreateMenuOpen(false);
      }
      if (switcherOpen && switcherWrapRef.current && !switcherWrapRef.current.contains(target)) {
        setSwitcherOpen(false);
        setPendingDeleteColId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (switcherOpen) {
          if (pendingDeleteColId) {
            setPendingDeleteColId(null);
          } else {
            setSwitcherOpen(false);
            switcherTriggerRef.current?.focus();
          }
        }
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
  }, [filterOpen, createMenuOpen, switcherOpen, pendingDeleteColId]);

  const keyword = debouncedSearch.trim().toLowerCase();
  const hasActiveFilter = methodFilter !== 'ALL' || deprecatedFilter !== 'all';

  const activeCollection = useMemo(() => {
    if (store.collections.length === 0) return null;
    if (store.activeCollectionId) {
      const found = store.collections.find((c) => c.id === store.activeCollectionId);
      if (found) return found;
    }
    return store.collections[0] ?? null;
  }, [store.collections, store.activeCollectionId]);

  const flatTree = useMemo(
    () =>
      buildSidebarFlatRows(activeCollection ? [activeCollection] : [], {
        keyword,
        methodFilter,
        deprecatedFilter,
        collapsedCols,
        collapsedFolders,
        expandedCaseEndpoints,
        omitCollectionHeader: true,
      }),
    [
      activeCollection,
      keyword,
      methodFilter,
      deprecatedFilter,
      collapsedCols,
      collapsedFolders,
      expandedCaseEndpoints,
    ],
  );

  useEffect(() => {
    const maxScroll = Math.max(0, flatTree.rows.length * SIDEBAR_ROW_HEIGHT - viewportHeight);
    if (scrollTop > maxScroll) {
      if (scrollRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      const el = listRef.current;
      if (el && el.scrollTop > maxScroll) {
        el.scrollTop = maxScroll;
      }
      setScrollTop(maxScroll);
    }
  }, [flatTree.rows.length, viewportHeight, scrollTop]);

  const virtualWindow = useMemo(
    () =>
      computeVirtualWindow({
        totalCount: flatTree.rows.length,
        scrollTop,
        viewportHeight,
        rowHeight: SIDEBAR_ROW_HEIGHT,
      }),
    [flatTree.rows.length, scrollTop, viewportHeight],
  );

  if (store.sidebarCollapsed) return null;

  const shortcutLabel = isMacPlatform() ? '⌘K' : 'Ctrl+K';
  const activeTab = store.tabs.find((tab) => tab.tabId === store.activeTabId);
  const activeEndpointId = activeTab?.endpoint.id ?? null;
  const activeCaseId = activeTab?.activeCaseId ?? null;
  const targetCollectionId =
    activeCollection?.id ?? activeTab?.collectionId ?? store.collections[0]?.id ?? null;

  const resetAllFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setMethodFilter('ALL');
    setDeprecatedFilter('all');
  };

  const handleListScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const nextTop = e.currentTarget.scrollTop;
    if (typeof requestAnimationFrame !== 'function') {
      setScrollTop(nextTop);
      return;
    }
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
    }
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      setScrollTop(nextTop);
    });
  };

  const totalFlatRows = flatTree.rows.length;
  const renderFlatRow = (row: SidebarFlatRow, rowIndex: number) => {
    const indentPx = Math.min(row.depth, 6) * 10;
    const treeItemAria = {
      role: 'treeitem' as const,
      'aria-level': row.depth + 1,
      'aria-setsize': totalFlatRows,
      'aria-posinset': rowIndex + 1,
    };
    if (row.kind === 'collection') {
      const { collection: col, collapsed: colCollapsed, visibleCount } = row;
      return (
        <div
          key={row.key}
          className="as-virtual-row"
          style={{ paddingLeft: indentPx }}
          {...treeItemAria}
        >
          <div className="as-tree-row">
            <button
              type="button"
              className="as-tree-toggle"
              aria-expanded={!colCollapsed}
              onClick={() => setCollapsedCols((prev) => ({ ...prev, [col.id]: !prev[col.id] }))}
            >
              {colCollapsed ? (
                <ChevronRight size={12} aria-hidden="true" />
              ) : (
                <ChevronDown size={12} aria-hidden="true" />
              )}
              <span className="as-tree-label" style={{ fontWeight: 600 }}>
                {col.name}
              </span>
              <span className="as-tree-count as-tabular">({visibleCount})</span>
            </button>
            <button
              type="button"
              className="as-hover-run"
              title={t('scopeDefaultsBtn')}
              aria-label={`${t('scopeDefaultsBtn')} ${col.name}`}
              onClick={() => {
                actions.openScopeDefaultsModal({ kind: 'collection', collectionId: col.id });
              }}
            >
              <SlidersHorizontal size={11} aria-hidden="true" />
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
              title={t('runnerDatasetBtn')}
              aria-label={`${t('runnerDatasetBtn')} ${col.name}`}
              onClick={() => {
                actions.openDatasetRunModal({
                  collectionId: col.id,
                  folderId: null,
                  collectionName: col.name,
                });
              }}
            >
              <Database size={11} aria-hidden="true" />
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
        </div>
      );
    }

    if (row.kind === 'folder') {
      const { collectionId, folder, displayCount, collapsed: fldCollapsed } = row;
      return (
        <div
          key={row.key}
          className="as-virtual-row"
          style={{ paddingLeft: indentPx }}
          {...treeItemAria}
        >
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
              <span className="as-tree-count as-tabular">({displayCount})</span>
            </button>
            <button
              type="button"
              className="as-hover-run"
              title={t('scopeDefaultsBtn')}
              aria-label={`${t('scopeDefaultsBtn')} ${folder.name}`}
              onClick={() => {
                actions.openScopeDefaultsModal({
                  kind: 'folder',
                  collectionId,
                  folderId: folder.id,
                });
              }}
            >
              <SlidersHorizontal size={11} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="as-hover-run"
              title={t('runFolder')}
              aria-label={`${t('runFolder')} ${folder.name}`}
              onClick={() => {
                void actions.runCollectionStream(collectionId, folder.id);
              }}
            >
              <Play size={11} aria-hidden="true" />
            </button>
          </div>
        </div>
      );
    }

    if (row.kind === 'endpoint') {
      const { collectionId, endpoint: ep, casesCount, casesExpanded } = row;
      const isDep = Boolean(ep.docMeta?.deprecated);
      return (
        <div
          key={row.key}
          className="as-virtual-row"
          style={{ paddingLeft: indentPx }}
          {...treeItemAria}
        >
          <div className="as-tree-ep-row">
            <button
              type="button"
              className="as-tree-row as-tree-item-btn"
              style={{ flex: 1 }}
              data-active={ep.id === activeEndpointId && !activeCaseId}
              data-deprecated={isDep}
              onClick={() => actions.openEndpointTab(collectionId, ep)}
            >
              <span className="as-tree-main">
                <span className="as-method-text" data-method={ep.method} data-deprecated={isDep}>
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
            {casesCount > 0 && (
              <button
                type="button"
                className="as-case-toggle-pill as-tabular"
                aria-expanded={casesExpanded}
                title={`${casesCount} cases`}
                onClick={() =>
                  setExpandedCaseEndpoints((prev) => ({ ...prev, [ep.id]: !prev[ep.id] }))
                }
              >
                <FlaskConical size={10} aria-hidden="true" />
                <span>{casesCount}</span>
              </button>
            )}
          </div>
        </div>
      );
    }

    const { collectionId, endpoint: ep, testCase: tc } = row;
    return (
      <div
        key={row.key}
        className="as-virtual-row"
        style={{ paddingLeft: indentPx }}
        {...treeItemAria}
      >
        <div className="as-tree-case-row">
          <button
            type="button"
            className="as-tree-row as-tree-item-btn as-tree-case-btn"
            data-active={ep.id === activeEndpointId && activeCaseId === tc.id}
            onClick={() => actions.openEndpointCaseTab(collectionId, ep, tc)}
          >
            <FlaskConical size={11} aria-hidden="true" className="as-case-icon" />
            <span className="as-tree-label">{tc.name}</span>
          </button>
          <button
            type="button"
            className="as-hover-run"
            title={t('caseDeleteAria')}
            aria-label={`${t('caseDeleteAria')} ${tc.name}`}
            onClick={() => void actions.deleteEndpointCase(collectionId, ep.id, tc.id)}
          >
            <X size={10} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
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
    if (inlinePrompt.kind === 'schema') {
      if (targetCollectionId) {
        const slashIdx = name.lastIndexOf('/');
        const folderPath = slashIdx > 0 ? name.slice(0, slashIdx).trim() : undefined;
        const modelName = slashIdx > 0 ? name.slice(slashIdx + 1).trim() : name;
        if (modelName) {
          await actions.createNewSchema(targetCollectionId, modelName, folderPath);
        }
      }
    } else if (inlinePrompt.kind === 'collection') {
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
      {(store.sidebarMode === 'collections' || store.sidebarMode === 'schemas') && (
        <div className="as-project-switcher" ref={switcherWrapRef}>
          <button
            ref={switcherTriggerRef}
            type="button"
            className="as-project-trigger"
            aria-haspopup="menu"
            aria-expanded={switcherOpen}
            title={activeCollection ? activeCollection.name : t('projectSwitcherTitle')}
            onClick={() => {
              setSwitcherOpen((v) => !v);
              setPendingDeleteColId(null);
              setFilterOpen(false);
              setCreateMenuOpen(false);
            }}
          >
            <Layers size={13} aria-hidden="true" className="as-project-icon" />
            <span className="as-project-name">
              {activeCollection ? activeCollection.name : t('projectSwitcherEmpty')}
            </span>
            {activeCollection && (
              <span className="as-project-count as-tabular">
                {store.collectionEndpointCounts?.[activeCollection.id] ??
                  activeCollection.endpoints.length}
              </span>
            )}
            <ChevronDown size={12} aria-hidden="true" className="as-project-chevron" />
          </button>

          {switcherOpen && (
            <div className="as-project-popover" role="menu" aria-label={t('projectSwitcherTitle')}>
              <div className="as-project-popover-head">
                <span>{t('projectSwitcherTitle')}</span>
                <span className="as-tabular">{store.collections.length}</span>
              </div>

              {store.collections.length === 0 ? (
                <div className="as-project-popover-empty">{t('projectSwitcherEmpty')}</div>
              ) : (
                <div className="as-project-list">
                  {store.collections.map((col) => {
                    const isActive = col.id === activeCollection?.id;
                    const isConfirming = pendingDeleteColId === col.id;
                    if (isConfirming) {
                      return (
                        <div key={col.id} className="as-project-delete-confirm">
                          <span className="as-project-delete-label" title={col.name}>
                            {t('deleteCollectionConfirm')}「{col.name}」?
                          </span>
                          <div className="as-project-delete-btns">
                            <button
                              type="button"
                              className="as-project-confirm-btn"
                              onClick={() => {
                                setPendingDeleteColId(null);
                                void actions.deleteCollection(col.id);
                              }}
                            >
                              {t('deleteCollectionConfirm')}
                            </button>
                            <button
                              type="button"
                              className="as-project-cancel-btn"
                              onClick={() => setPendingDeleteColId(null)}
                            >
                              {t('deleteCollectionCancel')}
                            </button>
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div key={col.id} className="as-project-item" data-active={isActive}>
                        <button
                          type="button"
                          role="menuitemradio"
                          aria-checked={isActive}
                          className="as-project-item-btn"
                          onClick={() => {
                            actions.selectCollection(col.id);
                            setSwitcherOpen(false);
                            setPendingDeleteColId(null);
                          }}
                        >
                          <span className="as-project-check" aria-hidden="true">
                            {isActive && <Check size={12} />}
                          </span>
                          <span className="as-project-item-name" title={col.name}>
                            {col.name}
                          </span>
                          <span className="as-project-item-count as-tabular">
                            {store.collectionEndpointCounts?.[col.id] ?? col.endpoints.length}
                          </span>
                        </button>
                        <div className="as-project-item-actions">
                          <button
                            type="button"
                            className="as-project-act-btn"
                            title={t('runCollection')}
                            aria-label={`${t('runCollection')} ${col.name}`}
                            onClick={() => {
                              setSwitcherOpen(false);
                              void actions.runCollectionStream(col.id, null);
                            }}
                          >
                            <Play size={11} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="as-project-act-btn"
                            title={t('scopeDefaultsBtn')}
                            aria-label={`${t('scopeDefaultsBtn')} ${col.name}`}
                            onClick={() => {
                              setSwitcherOpen(false);
                              actions.openScopeDefaultsModal({
                                kind: 'collection',
                                collectionId: col.id,
                              });
                            }}
                          >
                            <SlidersHorizontal size={11} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="as-project-act-btn"
                            title={t('exportCollection')}
                            aria-label={`${t('exportCollection')} ${col.name}`}
                            onClick={() => {
                              setSwitcherOpen(false);
                              actions.openExportCollectionModal(col.id);
                            }}
                          >
                            <Download size={11} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="as-project-act-btn as-project-act-danger"
                            title={t('deleteCollection')}
                            aria-label={`${t('deleteCollection')} ${col.name}`}
                            onClick={() => setPendingDeleteColId(col.id)}
                          >
                            <Trash2 size={11} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="as-project-footer">
                <button
                  type="button"
                  className="as-project-footer-btn"
                  onClick={() => {
                    setSwitcherOpen(false);
                    setPendingDeleteColId(null);
                    setInlinePrompt({ kind: 'collection', value: '' });
                  }}
                >
                  <Plus size={12} aria-hidden="true" />
                  <span>{t('newProjectBtn')}</span>
                </button>
                <button
                  type="button"
                  className="as-project-footer-btn"
                  onClick={() => {
                    setSwitcherOpen(false);
                    setPendingDeleteColId(null);
                    actions.setActiveModal('import-hub');
                  }}
                >
                  <Globe size={12} aria-hidden="true" />
                  <span>API Hub</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="as-sidebar-search">
        <div className="as-sidebar-search-wrap">
          <Search size={12} className="as-sidebar-search-icon" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            spellCheck={false}
            value={search}
            placeholder={
              store.sidebarMode === 'schemas'
                ? t('searchSchemasPlaceholder')
                : t('searchPlaceholder')
            }
            aria-label={
              store.sidebarMode === 'schemas'
                ? t('searchSchemasPlaceholder')
                : t('searchPlaceholder')
            }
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
                    actions.setSidebarMode('schemas');
                    setInlinePrompt({ kind: 'schema', value: '' });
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
        <form
          className="as-sidebar-inline-prompt"
          onSubmit={(e) => void handleSubmitInlinePrompt(e)}
        >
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

      <div className="as-sidebar-list" ref={listRef} onScroll={handleListScroll}>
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
          ) : activeCollection &&
            activeCollection.endpoints.length === 0 &&
            activeCollection.folders.length === 0 ? (
            <div className="as-sidebar-empty">
              <p className="as-sidebar-empty-text">{t('emptyActiveCollection')}</p>
              <Button type="button" variant="outline" size="xs" onClick={handleCreateHttp}>
                <Plus size={11} aria-hidden="true" />
                <span>{t('createMenuHttp')}</span>
              </Button>
            </div>
          ) : (keyword || hasActiveFilter) && flatTree.totalMatchedEndpoints === 0 ? (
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
          ) : virtualWindow.virtualized ? (
            <div
              role="tree"
              aria-label={t('collections')}
              className="as-virtual-spacer"
              data-virtualized="true"
              data-total-rows={flatTree.rows.length}
              style={{ height: virtualWindow.totalHeight }}
            >
              <div
                className="as-virtual-window"
                style={{ transform: `translateY(${virtualWindow.offsetY}px)` }}
              >
                {flatTree.rows
                  .slice(virtualWindow.startIndex, virtualWindow.endIndex)
                  .map((row, sliceIdx) => renderFlatRow(row, virtualWindow.startIndex + sliceIdx))}
              </div>
            </div>
          ) : (
            <div
              role="tree"
              aria-label={t('collections')}
              className="as-virtual-plain"
              data-virtualized="false"
            >
              {flatTree.rows.map((row, idx) => renderFlatRow(row, idx))}
            </div>
          )
        ) : store.sidebarMode === 'schemas' ? (
          <SidebarSchemasPane
            store={store}
            actions={actions}
            ui={ui}
            t={t}
            targetCollectionId={targetCollectionId}
            debouncedSearch={debouncedSearch}
            scrollTop={scrollTop}
            viewportHeight={viewportHeight}
            onStartNewSchema={() => setInlinePrompt({ kind: 'schema', value: '' })}
          />
        ) : (
          <SidebarHistoryPane
            store={store}
            actions={actions}
            ui={ui}
            t={t}
            methodFilter={methodFilter}
            keyword={keyword}
            formatShortMethod={formatShortMethod}
            onResetFilters={() => {
              resetAllFilters();
              searchInputRef.current?.focus();
            }}
          />
        )}
      </div>

      <div className="as-sidebar-footer">
        <div
          className="as-segmented"
          role="tablist"
          aria-label="Sidebar View"
          onKeyDown={(e) => {
            const modes: ReadonlyArray<'collections' | 'schemas' | 'history'> = [
              'collections',
              'schemas',
              'history',
            ];
            if (
              e.key === 'ArrowRight' ||
              e.key === 'ArrowLeft' ||
              e.key === 'Home' ||
              e.key === 'End'
            ) {
              e.preventDefault();
              const curIdx = modes.indexOf(store.sidebarMode);
              const nextIdx =
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? modes.length - 1
                    : e.key === 'ArrowRight'
                      ? (curIdx + 1) % modes.length
                      : (curIdx - 1 + modes.length) % modes.length;
              actions.setSidebarMode(modes[nextIdx]!);
              const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
              tabs[nextIdx]?.focus();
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
            tabIndex={store.sidebarMode === 'schemas' ? 0 : -1}
            aria-selected={store.sidebarMode === 'schemas'}
            className="as-segmented-btn"
            data-active={store.sidebarMode === 'schemas'}
            onClick={() => actions.setSidebarMode('schemas')}
          >
            <Box size={11} aria-hidden="true" />
            <span>
              {t('sidebarSchemasTab')}
              {targetCollectionId &&
              (store.schemasByCollection?.[targetCollectionId]?.length ?? 0) > 0
                ? ` (${store.schemasByCollection?.[targetCollectionId]!.length})`
                : ''}
            </span>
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
