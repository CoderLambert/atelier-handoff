/**
 * @file 渲染可折叠左侧栏：搜索框（支持 Ctrl+K / ⌘K 快捷键聚焦）、「+ 新建」、集合/目录树（Method 徽章与悬停 ▶ 一键运行）及底部「集合 | 历史」切换。
 * @implementation 支持按名称/URL/Method 过滤接口，响应外部快捷键信号自动聚焦搜索框并支持 Escape 清空，目录与集合行悬停展示一键流式批量运行按钮，历史视图展示脱敏记录并支持点击快速打开。
 * @updated 2026-12-18T23:48:00-08:00
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Folder,
  FolderOpen,
  Layers,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { ApiEndpoint } from '../../shared/types.js';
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

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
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
  const [collapsedCols, setCollapsedCols] = useState<Record<string, boolean>>({});
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const searchInputRef = useRef<HTMLInputElement | null>(null);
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

  if (store.sidebarCollapsed) return null;

  const shortcutLabel = isMacPlatform() ? '⌘K' : 'Ctrl+K';

  const activeEndpointId =
    store.tabs.find((tab) => tab.tabId === store.activeTabId)?.endpoint.id ?? null;
  const keyword = search.trim().toLowerCase();

  const matchesSearch = (ep: ApiEndpoint): boolean => {
    if (!keyword) return true;
    return (
      ep.name.toLowerCase().includes(keyword) ||
      ep.url.toLowerCase().includes(keyword) ||
      ep.method.toLowerCase().includes(keyword)
    );
  };

  const handleQuickNew = () => {
    if (store.collections.length > 0) {
      void actions.createNewEndpointInCollection(store.collections[0]!.id, null);
    } else {
      actions.openScratchTab({ name: t('unsavedRequest') });
    }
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
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={handleQuickNew}
          title={t('newBtn')}
        >
          <Plus size={12} aria-hidden="true" />
          <span>{t('newBtn')}</span>
        </Button>
      </div>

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
          ) : keyword && !store.collections.some((c) => c.endpoints.some(matchesSearch)) ? (
            <div className="as-sidebar-empty">
              <p className="as-sidebar-empty-text">{t('noMatchingEndpoints')}</p>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setSearch('');
                  searchInputRef.current?.focus();
                }}
              >
                <span>{t('clearSearch')}</span>
              </Button>
            </div>
          ) : (
            store.collections.map((col) => {
              const colCollapsed = Boolean(collapsedCols[col.id]);
              const visibleEndpoints = col.endpoints.filter(matchesSearch);
              if (keyword && visibleEndpoints.length === 0) return null;

              const rootEndpoints = visibleEndpoints.filter((ep) => !ep.folderId);

              return (
                <div key={col.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div
                    className="as-tree-row"
                    role="button"
                    tabIndex={0}
                    aria-expanded={!colCollapsed}
                    onClick={() =>
                      setCollapsedCols((prev) => ({ ...prev, [col.id]: !prev[col.id] }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setCollapsedCols((prev) => ({ ...prev, [col.id]: !prev[col.id] }));
                      }
                    }}
                  >
                    <div className="as-tree-main">
                      {colCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                      <span className="as-tree-label" style={{ fontWeight: 600 }}>
                        {col.name}
                      </span>
                      <span style={{ fontSize: 10, color: 'var(--ui-muted-foreground)' }}>
                        ({col.endpoints.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      className="as-hover-run"
                      title={t('runCollection')}
                      aria-label={`${t('runCollection')} ${col.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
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
                        if (keyword && folderEndpoints.length === 0) return null;
                        const fldCollapsed = Boolean(collapsedFolders[folder.id]);

                        return (
                          <div key={folder.id}>
                            <div
                              className="as-tree-row"
                              role="button"
                              tabIndex={0}
                              aria-expanded={!fldCollapsed}
                              onClick={() =>
                                setCollapsedFolders((prev) => ({
                                  ...prev,
                                  [folder.id]: !prev[folder.id],
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setCollapsedFolders((prev) => ({
                                    ...prev,
                                    [folder.id]: !prev[folder.id],
                                  }));
                                }
                              }}
                            >
                              <div className="as-tree-main">
                                {fldCollapsed ? (
                                  <Folder size={12} aria-hidden="true" />
                                ) : (
                                  <FolderOpen size={12} aria-hidden="true" />
                                )}
                                <span className="as-tree-label">{folder.name}</span>
                              </div>
                              <button
                                type="button"
                                className="as-hover-run"
                                title={t('runFolder')}
                                aria-label={`${t('runFolder')} ${folder.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void actions.runCollectionStream(col.id, folder.id);
                                }}
                              >
                                <Play size={11} aria-hidden="true" />
                              </button>
                            </div>

                            {!fldCollapsed && (
                              <div style={{ paddingLeft: 12 }}>
                                {folderEndpoints.map((ep) => (
                                  <div
                                    key={ep.id}
                                    className="as-tree-row"
                                    role="button"
                                    tabIndex={0}
                                    data-active={ep.id === activeEndpointId}
                                    onClick={() => actions.openEndpointTab(col.id, ep)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        actions.openEndpointTab(col.id, ep);
                                      }
                                    }}
                                  >
                                    <div className="as-tree-main">
                                      <span className="as-method" data-method={ep.method}>
                                        {ep.method}
                                      </span>
                                      <span className="as-tree-label" title={ep.url}>
                                        {ep.name}
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {rootEndpoints.map((ep) => (
                        <div
                          key={ep.id}
                          className="as-tree-row"
                          role="button"
                          tabIndex={0}
                          data-active={ep.id === activeEndpointId}
                          onClick={() => actions.openEndpointTab(col.id, ep)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              actions.openEndpointTab(col.id, ep);
                            }
                          }}
                        >
                          <div className="as-tree-main">
                            <span className="as-method" data-method={ep.method}>
                              {ep.method}
                            </span>
                            <span className="as-tree-label" title={ep.url}>
                              {ep.name}
                            </span>
                          </div>
                        </div>
                      ))}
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
        ) : (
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
            {store.history
              .filter(
                (h) =>
                  !keyword ||
                  h.url.toLowerCase().includes(keyword) ||
                  (h.endpointName ?? '').toLowerCase().includes(keyword),
              )
              .map((item) => (
                <div
                  key={item.id}
                  className="as-tree-row"
                  onClick={() =>
                    actions.openScratchTab({
                      name: item.endpointName || `${item.method} ${item.url}`,
                      method: item.requestSnapshot.method,
                      url: item.requestSnapshot.url,
                      headers: item.requestSnapshot.headers,
                      params: item.requestSnapshot.params,
                      body: item.requestSnapshot.body,
                    })
                  }
                >
                  <div className="as-tree-main">
                    <span className="as-method" data-method={item.method}>
                      {item.method}
                    </span>
                    <span className="as-tree-label" title={item.url}>
                      {item.endpointName || item.url}
                    </span>
                  </div>
                  <span
                    style={{
                      fontSize: 10,
                      fontFamily: 'var(--font-mono, monospace)',
                      color: item.ok ? 'var(--ui-success, #15803d)' : 'var(--ui-destructive, #b91c1c)',
                      flexShrink: 0,
                    }}
                  >
                    {item.status ?? 'ERR'}
                  </span>
                </div>
              ))}
          </div>
        )}
      </div>

      <div className="as-sidebar-footer">
        <div className="as-segmented" role="tablist" aria-label="Sidebar View">
          <button
            type="button"
            role="tab"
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
