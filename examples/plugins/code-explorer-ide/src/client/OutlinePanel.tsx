/**
 * @file Code Explorer IDE 侧栏底部可折叠、可上下拖拽调整高度的代码大纲（Outline）面板。
 * @implementation 协调 LSP/正则符号提取、排序与过滤状态及键盘导航，将拖拽缩放、过滤栏与符号行委托至 outline-panel/ 子模块。
 * @updated 2026-12-29T23:44:00-08:00
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  ArrowDown01,
  ArrowDownAZ,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Filter,
  ListTree,
} from 'lucide-react';
import { HostTooltip } from './host-ui-registry';
import { usePluginI18n } from './i18n';
import { focusMonacoEditorInput, resolveListNavigationKey } from './keyboard-navigation';
import { OutlineFilterBar } from './outline-panel/OutlineFilterBar';
import { OutlineRow } from './outline-panel/OutlineRow';
import { useOutlineResize } from './outline-panel/useOutlineResize';
import {
  FALLBACK_MAX_OUTLINE_HEIGHT,
  MIN_OUTLINE_HEIGHT,
  OUTLINE_SORT_STORAGE_KEY,
  OUTLINE_STRUCTURE_ONLY_STORAGE_KEY,
  buildOutlineTree,
  collectExpandableOutlineIds,
  extractDocumentSymbols,
  flattenVisibleOutlineRows,
  mapLspDocumentSymbolsToOutline,
  readStoredSortMode,
  readStoredStructureOnly,
  type OutlineSortMode,
  type OutlineSymbol,
} from './outline-utils';

export interface OutlinePanelProps {
  readonly activePath: string | null;
  readonly activeContent: string;
  readonly activeLanguage?: string;
  readonly sdk?: AtelierHostSDK;
  readonly projectId?: string | null;
  readonly focusRequestSeq?: number;
  readonly onSelectSymbol: (symbol: OutlineSymbol) => void;
}

export function OutlinePanel({
  activePath,
  activeContent,
  activeLanguage,
  sdk,
  projectId,
  focusRequestSeq = 0,
  onSelectSymbol,
}: OutlinePanelProps) {
  const { t } = usePluginI18n();
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState('');
  const [sortMode, setSortMode] = useState<OutlineSortMode>(() => readStoredSortMode());
  const [structureOnly, setStructureOnly] = useState<boolean>(() => readStoredStructureOnly());
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [activeIndex, setActiveIndex] = useState(0);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const lastFocusSeqRef = useRef(0);
  const [lspSymbols, setLspSymbols] = useState<readonly OutlineSymbol[] | null>(null);
  const reqGenRef = useRef(0);
  const sectionRef = useRef<HTMLElement | null>(null);

  const {
    bodyHeight,
    resizing,
    handleResizePointerDown,
    handleResizeDoubleClick,
    handleResizeKeyDown,
  } = useOutlineResize(sectionRef);

  useEffect(() => {
    setFilter('');
    setLspSymbols(null);
    setCollapsedIds(new Set());
  }, [activePath, projectId]);

  useEffect(() => {
    const getDocumentSymbols = sdk?.workbench?.diagnostics?.getDocumentSymbols;
    if (!expanded || !activePath || !projectId || !getDocumentSymbols) {
      setLspSymbols(null);
      return;
    }
    const gen = ++reqGenRef.current;
    let alive = true;
    const timer = setTimeout(() => {
      void getDocumentSymbols({ path: activePath, projectId })
        .then((res) => {
          if (!alive || reqGenRef.current !== gen) return;
          if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
            setLspSymbols(mapLspDocumentSymbolsToOutline(res.data));
          } else {
            setLspSymbols(null);
          }
        })
        .catch(() => {
          if (alive && reqGenRef.current === gen) {
            setLspSymbols(null);
          }
        });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [activeContent, activePath, expanded, projectId, sdk]);

  const handleToggleSortMode = useCallback(() => {
    setSortMode((prev) => {
      const next: OutlineSortMode = prev === 'position' ? 'name' : 'position';
      try {
        window.localStorage.setItem(OUTLINE_SORT_STORAGE_KEY, next);
      } catch {
        // Ignore storage restrictions.
      }
      return next;
    });
  }, []);

  const handleToggleStructureOnly = useCallback(() => {
    setStructureOnly((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(OUTLINE_STRUCTURE_ONLY_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage restrictions.
      }
      return next;
    });
  }, []);

  const fallbackSymbols = useMemo(() => {
    if (!activePath || !activeContent) return [];
    return extractDocumentSymbols(activeContent, activePath, activeLanguage);
  }, [activeContent, activeLanguage, activePath]);
  const allSymbols = lspSymbols && lspSymbols.length > 0 ? lspSymbols : fallbackSymbols;
  const outlineTree = useMemo(() => buildOutlineTree(allSymbols), [allSymbols]);
  const expandableIds = useMemo(() => collectExpandableOutlineIds(outlineTree), [outlineTree]);

  const allCollapsed = useMemo(
    () => expandableIds.length > 0 && expandableIds.every((id) => collapsedIds.has(id)),
    [collapsedIds, expandableIds],
  );

  const visibleRows = useMemo(
    () =>
      flattenVisibleOutlineRows(outlineTree, {
        filter,
        sortMode,
        structureOnly,
        collapsedIds,
      }),
    [collapsedIds, filter, outlineTree, sortMode, structureOnly],
  );

  const handleToggleCollapseAll = useCallback(() => {
    if (expandableIds.length === 0) return;
    setCollapsedIds((prev) => {
      const isCurrentlyAllCollapsed = expandableIds.every((id) => prev.has(id));
      return isCurrentlyAllCollapsed ? new Set() : new Set(expandableIds);
    });
  }, [expandableIds]);

  const toggleNodeCollapsed = useCallback((nodeId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  }, []);

  const handleChevronClick = useCallback(
    (event: ReactMouseEvent<HTMLSpanElement>, nodeId: string) => {
      event.preventDefault();
      event.stopPropagation();
      toggleNodeCollapsed(nodeId);
    },
    [toggleNodeCollapsed],
  );

  const safeActiveIndex =
    visibleRows.length > 0 ? Math.min(Math.max(activeIndex, 0), visibleRows.length - 1) : -1;

  useEffect(() => {
    setActiveIndex(0);
  }, [filter, activePath, structureOnly, sortMode]);

  useEffect(() => {
    if (focusRequestSeq <= lastFocusSeqRef.current) return;
    lastFocusSeqRef.current = focusRequestSeq;
    setExpanded(true);
    setActiveIndex(0);
    const rafId = requestAnimationFrame(() => {
      filterInputRef.current?.focus();
      filterInputRef.current?.select();
    });
    return () => cancelAnimationFrame(rafId);
  }, [focusRequestSeq]);

  useEffect(() => {
    if (!expanded || safeActiveIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>('[data-active="true"]');
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [expanded, safeActiveIndex]);

  const handleOutlineKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      const activeRow = safeActiveIndex >= 0 ? visibleRows[safeActiveIndex] : undefined;
      if (
        event.target !== filterInputRef.current &&
        activeRow &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      ) {
        if (event.key === 'ArrowLeft' && activeRow.hasChildren && activeRow.isExpanded) {
          event.preventDefault();
          toggleNodeCollapsed(activeRow.id);
          return;
        }
        if (event.key === 'ArrowRight' && activeRow.hasChildren && !activeRow.isExpanded) {
          event.preventDefault();
          toggleNodeCollapsed(activeRow.id);
          return;
        }
      }

      const nav = resolveListNavigationKey(event.key, safeActiveIndex, visibleRows.length);
      if (nav.action === 'move') {
        event.preventDefault();
        setActiveIndex(nav.nextIndex);
      } else if (nav.action === 'select') {
        const target = visibleRows[nav.nextIndex];
        if (target) {
          event.preventDefault();
          onSelectSymbol(target.symbol);
        }
      } else if (nav.action === 'escape') {
        event.preventDefault();
        if (filter.trim().length > 0) {
          setFilter('');
        } else {
          focusMonacoEditorInput();
        }
      }
    },
    [filter, onSelectSymbol, safeActiveIndex, toggleNodeCollapsed, visibleRows],
  );

  const hasAnyChildren = expandableIds.length > 0;

  return (
    <section
      ref={sectionRef}
      className="ce-outline-section"
      data-expanded={expanded ? 'true' : 'false'}
      data-resizing={resizing ? 'true' : 'false'}
    >
      {expanded && (
        <HostTooltip content={t('outline.resizeTitle')}>
          <div
            className="ce-outline-resizer"
            role="separator"
            aria-orientation="horizontal"
            aria-label={t('outline.resizeAria')}
            aria-valuemin={MIN_OUTLINE_HEIGHT}
            aria-valuemax={FALLBACK_MAX_OUTLINE_HEIGHT}
            aria-valuenow={bodyHeight}
            tabIndex={0}
            data-resizing={resizing ? 'true' : 'false'}
            onPointerDown={handleResizePointerDown}
            onDoubleClick={handleResizeDoubleClick}
            onKeyDown={handleResizeKeyDown}
          />
        </HostTooltip>
      )}

      <div className="ce-outline-header-row">
        <button
          type="button"
          className="ce-outline-header-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? (
            <ChevronDown size={12} aria-hidden="true" />
          ) : (
            <ChevronRight size={12} aria-hidden="true" />
          )}
          <ListTree size={12} aria-hidden="true" />
          <span>{t('outline.title')}</span>
        </button>

        <div className="ce-outline-header-actions">
          {allSymbols.length > 0 && (
            <span className="ce-outline-count">
              {t('outline.count', { count: allSymbols.length })}
            </span>
          )}
          {expanded && allSymbols.length > 0 && (
            <>
              <HostTooltip
                content={
                  sortMode === 'name' ? t('outline.sortByPosition') : t('outline.sortByName')
                }
              >
                <button
                  type="button"
                  className="ce-outline-action-btn"
                  data-active={sortMode === 'name' ? 'true' : undefined}
                  aria-label={
                    sortMode === 'name' ? t('outline.sortByPosition') : t('outline.sortByName')
                  }
                  aria-pressed={sortMode === 'name'}
                  onClick={handleToggleSortMode}
                >
                  {sortMode === 'name' ? (
                    <ArrowDownAZ size={12} aria-hidden="true" />
                  ) : (
                    <ArrowDown01 size={12} aria-hidden="true" />
                  )}
                </button>
              </HostTooltip>
              <HostTooltip
                content={structureOnly ? t('outline.showAllSymbols') : t('outline.structureOnly')}
              >
                <button
                  type="button"
                  className="ce-outline-action-btn"
                  data-active={structureOnly ? 'true' : undefined}
                  aria-label={
                    structureOnly ? t('outline.showAllSymbols') : t('outline.structureOnly')
                  }
                  aria-pressed={structureOnly}
                  onClick={handleToggleStructureOnly}
                >
                  <Filter size={11.5} aria-hidden="true" />
                </button>
              </HostTooltip>
              {hasAnyChildren && (
                <HostTooltip
                  content={allCollapsed ? t('outline.expandAll') : t('outline.collapseAll')}
                >
                  <button
                    type="button"
                    className="ce-outline-action-btn"
                    aria-label={allCollapsed ? t('outline.expandAll') : t('outline.collapseAll')}
                    onClick={handleToggleCollapseAll}
                  >
                    {allCollapsed ? (
                      <ChevronsUpDown size={12} aria-hidden="true" />
                    ) : (
                      <ChevronsDownUp size={12} aria-hidden="true" />
                    )}
                  </button>
                </HostTooltip>
              )}
            </>
          )}
        </div>
      </div>

      {expanded && (
        <div className="ce-outline-body" style={{ height: `${bodyHeight}px` }}>
          {!activePath ? (
            <div className="ce-outline-empty">{t('outline.noActiveFile')}</div>
          ) : (
            <>
              {(allSymbols.length > 0 || filter.trim().length > 0) && (
                <OutlineFilterBar
                  filterInputRef={filterInputRef}
                  filter={filter}
                  structureOnly={structureOnly}
                  safeActiveIndex={safeActiveIndex}
                  onFilterChange={setFilter}
                  onKeyDown={handleOutlineKeyDown}
                  onToggleStructureOnly={handleToggleStructureOnly}
                  t={t}
                />
              )}
              {visibleRows.length === 0 ? (
                <div className="ce-outline-empty">{t('outline.empty')}</div>
              ) : (
                <div
                  ref={listRef}
                  className="ce-outline-list"
                  role="listbox"
                  aria-label={t('outline.title')}
                  onKeyDown={handleOutlineKeyDown}
                >
                  {visibleRows.map((row, idx) => (
                    <OutlineRow
                      key={row.id}
                      row={row}
                      index={idx}
                      isActive={idx === safeActiveIndex}
                      hasAnyChildren={hasAnyChildren}
                      onHover={setActiveIndex}
                      onSelect={(rowIdx, sym) => {
                        setActiveIndex(rowIdx);
                        onSelectSymbol(sym);
                      }}
                      onChevronClick={handleChevronClick}
                      onToggleNodeCollapsed={toggleNodeCollapsed}
                      t={t}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
