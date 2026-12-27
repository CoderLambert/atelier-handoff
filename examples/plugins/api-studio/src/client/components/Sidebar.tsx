/**
 * @file 渲染可折叠左侧栏：搜索框（Ctrl+K / ⌘K）、筛选漏斗（Method / 已弃用）、紧凑「+」新建菜单（HTTP/GraphQL/WS/SSE/目录/集合）、纯文本彩色短 Method 目录树与底部「集合 | 历史」切换。
 * @implementation 对标 Apifox 侧栏高密度扫视体验，编排 SidebarProjectSwitcher、SidebarToolbar、SidebarTreeRow、SidebarSchemasPane 与 SidebarHistoryPane。
 * @updated 2026-12-27T04:36:00-06:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Clock, Layers, Plus } from 'lucide-react';
import {
  buildSidebarFlatRows,
  computeVirtualWindow,
  SIDEBAR_ROW_HEIGHT,
  type SidebarDeprecatedFilter,
} from '../../shared/sidebar-virtual.js';
import type { ApiEndpoint, HttpMethod } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../store.js';
import type { HostUiKit } from './ui-types.js';
import { SidebarHistoryPane } from './sidebar/SidebarHistoryPane.js';
import { SidebarProjectSwitcher } from './sidebar/SidebarProjectSwitcher.js';
import { SidebarSchemasPane } from './sidebar/SidebarSchemasPane.js';
import { SidebarToolbar, type SidebarInlinePrompt } from './sidebar/SidebarToolbar.js';
import { SidebarTreeRow } from './sidebar/SidebarTreeRow.js';

interface SidebarProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  focusSearchSeq?: number;
}

type DeprecatedFilter = SidebarDeprecatedFilter;
const SEARCH_DEBOUNCE_MS = 120;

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
  const [inlinePrompt, setInlinePrompt] = useState<SidebarInlinePrompt | null>(null);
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

  const renderTreeRow = (row: (typeof flatTree.rows)[number], rowIndex: number) => (
    <SidebarTreeRow
      key={row.key}
      row={row}
      rowIndex={rowIndex}
      totalRows={flatTree.rows.length}
      activeEndpointId={activeEndpointId}
      activeCaseId={activeCaseId}
      actions={actions}
      t={t}
      formatShortMethod={formatShortMethod}
      onToggleCollection={(colId) =>
        setCollapsedCols((prev) => ({ ...prev, [colId]: !prev[colId] }))
      }
      onToggleFolder={(folderId) =>
        setCollapsedFolders((prev) => ({ ...prev, [folderId]: !prev[folderId] }))
      }
      onToggleEndpointCases={(epId) =>
        setExpandedCaseEndpoints((prev) => ({ ...prev, [epId]: !prev[epId] }))
      }
    />
  );

  return (
    <aside className="as-sidebar" aria-label="API Collections & History">
      {(store.sidebarMode === 'collections' || store.sidebarMode === 'schemas') && (
        <SidebarProjectSwitcher
          store={store}
          actions={actions}
          t={t}
          activeCollection={activeCollection}
          switcherOpen={switcherOpen}
          pendingDeleteColId={pendingDeleteColId}
          switcherWrapRef={switcherWrapRef}
          switcherTriggerRef={switcherTriggerRef}
          onToggleOpen={() => {
            setSwitcherOpen((v) => !v);
            setPendingDeleteColId(null);
            setFilterOpen(false);
            setCreateMenuOpen(false);
          }}
          onClose={() => {
            setSwitcherOpen(false);
            setPendingDeleteColId(null);
          }}
          onSetPendingDeleteColId={setPendingDeleteColId}
          onStartNewCollection={() => setInlinePrompt({ kind: 'collection', value: '' })}
        />
      )}

      <SidebarToolbar
        sidebarMode={store.sidebarMode}
        search={search}
        shortcutLabel={shortcutLabel}
        methodFilter={methodFilter}
        deprecatedFilter={deprecatedFilter}
        hasActiveFilter={hasActiveFilter}
        filterOpen={filterOpen}
        createMenuOpen={createMenuOpen}
        targetCollectionId={targetCollectionId}
        inlinePrompt={inlinePrompt}
        searchInputRef={searchInputRef}
        filterWrapRef={filterWrapRef}
        filterTriggerRef={filterTriggerRef}
        createWrapRef={createWrapRef}
        createTriggerRef={createTriggerRef}
        actions={actions}
        t={t}
        formatShortMethod={formatShortMethod}
        onSearchChange={setSearch}
        onToggleFilterOpen={() => setFilterOpen((v) => !v)}
        onToggleCreateMenuOpen={() => setCreateMenuOpen((v) => !v)}
        onCloseCreateMenu={() => setCreateMenuOpen(false)}
        onSetMethodFilter={setMethodFilter}
        onSetDeprecatedFilter={setDeprecatedFilter}
        onCreateHttp={handleCreateHttp}
        onCreateGraphql={handleCreateGraphql}
        onSetInlinePrompt={setInlinePrompt}
        onSubmitInlinePrompt={(e) => void handleSubmitInlinePrompt(e)}
      />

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
                  .map((row, sliceIdx) => renderTreeRow(row, virtualWindow.startIndex + sliceIdx))}
              </div>
            </div>
          ) : (
            <div
              role="tree"
              aria-label={t('collections')}
              className="as-virtual-plain"
              data-virtualized="false"
            >
              {flatTree.rows.map((row, idx) => renderTreeRow(row, idx))}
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
