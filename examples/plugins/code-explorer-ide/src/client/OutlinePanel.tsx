/**
 * @file Code Explorer IDE 侧栏底部可折叠、可上下拖拽调整高度的代码大纲（Outline）面板。
 * @implementation 优先通过宿主 LSP documentSymbol 并在不可用时回退正则提取当前激活文件的符号，支持树形层级引导线、节点折叠/展开、语义色徽章、按位置/名称排序、仅看结构过滤、键盘导航与高度持久化。
 * @updated 2026-12-23T17:26:00-08:00
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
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
  Search,
  X,
} from 'lucide-react';
import { usePluginI18n } from './i18n';
import { focusMonacoEditorInput, resolveListNavigationKey } from './keyboard-navigation';
import {
  buildOutlineTree,
  collectExpandableOutlineIds,
  extractDocumentSymbols,
  flattenVisibleOutlineRows,
  mapLspDocumentSymbolsToOutline,
  type OutlineSortMode,
  type OutlineSymbol,
  type OutlineSymbolKind,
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

const OUTLINE_HEIGHT_STORAGE_KEY = 'ce.outline.height';
const OUTLINE_SORT_STORAGE_KEY = 'ce.outline.sortMode';
const OUTLINE_STRUCTURE_ONLY_STORAGE_KEY = 'ce.outline.structureOnly';
const DEFAULT_OUTLINE_HEIGHT = 240;
const MIN_OUTLINE_HEIGHT = 80;
const FALLBACK_MAX_OUTLINE_HEIGHT = 520;
const KEYBOARD_RESIZE_STEP = 24;
const INDENT_STEP_PX = 16;
const BASE_PADDING_PX = 8;

function clampOutlineHeight(value: number, maxHeight: number): number {
  const safeMax = Math.max(MIN_OUTLINE_HEIGHT, Math.round(maxHeight));
  return Math.max(MIN_OUTLINE_HEIGHT, Math.min(safeMax, Math.round(value)));
}

function readStoredOutlineHeight(): number {
  if (typeof window === 'undefined') return DEFAULT_OUTLINE_HEIGHT;
  try {
    const raw = window.localStorage.getItem(OUTLINE_HEIGHT_STORAGE_KEY);
    if (!raw) return DEFAULT_OUTLINE_HEIGHT;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return DEFAULT_OUTLINE_HEIGHT;
    return clampOutlineHeight(parsed, FALLBACK_MAX_OUTLINE_HEIGHT);
  } catch {
    return DEFAULT_OUTLINE_HEIGHT;
  }
}

function writeStoredOutlineHeight(height: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OUTLINE_HEIGHT_STORAGE_KEY, String(Math.round(height)));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

function readStoredSortMode(): OutlineSortMode {
  if (typeof window === 'undefined') return 'position';
  try {
    return window.localStorage.getItem(OUTLINE_SORT_STORAGE_KEY) === 'name' ? 'name' : 'position';
  } catch {
    return 'position';
  }
}

function readStoredStructureOnly(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(OUTLINE_STRUCTURE_ONLY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

const KIND_BADGE: Record<OutlineSymbolKind, { readonly label: string; readonly cls: string }> = {
  function: { label: 'fn', cls: 'ce-outline-kind--fn' },
  method: { label: 'm', cls: 'ce-outline-kind--method' },
  class: { label: 'C', cls: 'ce-outline-kind--cls' },
  interface: { label: 'I', cls: 'ce-outline-kind--iface' },
  type: { label: 'T', cls: 'ce-outline-kind--iface' },
  enum: { label: 'E', cls: 'ce-outline-kind--cls' },
  const: { label: 'v', cls: 'ce-outline-kind--var' },
  heading: { label: '#', cls: 'ce-outline-kind--heading' },
  property: { label: 'p', cls: 'ce-outline-kind--prop' },
};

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
  const [bodyHeight, setBodyHeight] = useState<number>(() => readStoredOutlineHeight());
  const [resizing, setResizing] = useState(false);
  const reqGenRef = useRef(0);
  const sectionRef = useRef<HTMLElement | null>(null);
  const bodyHeightRef = useRef(bodyHeight);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  bodyHeightRef.current = bodyHeight;

  useEffect(() => {
    return () => {
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    };
  }, []);

  const computeMaxHeight = useCallback((): number => {
    const parentHeight = sectionRef.current?.parentElement?.clientHeight ?? 0;
    if (parentHeight > 180) {
      return Math.max(MIN_OUTLINE_HEIGHT, Math.floor(parentHeight * 0.72) - 32);
    }
    return FALLBACK_MAX_OUTLINE_HEIGHT;
  }, []);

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

  const handleResizePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();

      const startY = event.clientY;
      const startHeight = bodyHeightRef.current;
      const maxHeight = computeMaxHeight();
      setResizing(true);

      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';

      let latestHeight = startHeight;

      const onPointerMove = (moveEvent: PointerEvent) => {
        const deltaY = startY - moveEvent.clientY;
        latestHeight = clampOutlineHeight(startHeight + deltaY, maxHeight);
        setBodyHeight(latestHeight);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', finishResize);
        window.removeEventListener('pointercancel', finishResize);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        if (resizeCleanupRef.current === cleanup) {
          resizeCleanupRef.current = null;
        }
      };

      const finishResize = () => {
        cleanup();
        setResizing(false);
        writeStoredOutlineHeight(latestHeight);
      };

      resizeCleanupRef.current?.();
      resizeCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', finishResize);
      window.addEventListener('pointercancel', finishResize);
    },
    [computeMaxHeight],
  );

  const handleResizeDoubleClick = useCallback(() => {
    const next = clampOutlineHeight(DEFAULT_OUTLINE_HEIGHT, computeMaxHeight());
    setBodyHeight(next);
    writeStoredOutlineHeight(next);
  }, [computeMaxHeight]);

  const handleResizeKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const maxHeight = computeMaxHeight();
      let next: number | null = null;
      if (event.key === 'ArrowUp') {
        next = clampOutlineHeight(bodyHeightRef.current + KEYBOARD_RESIZE_STEP, maxHeight);
      } else if (event.key === 'ArrowDown') {
        next = clampOutlineHeight(bodyHeightRef.current - KEYBOARD_RESIZE_STEP, maxHeight);
      } else if (event.key === 'Home') {
        next = MIN_OUTLINE_HEIGHT;
      } else if (event.key === 'End') {
        next = maxHeight;
      } else if (event.key === 'Enter' || event.key === ' ') {
        next = clampOutlineHeight(DEFAULT_OUTLINE_HEIGHT, maxHeight);
      }
      if (next !== null) {
        event.preventDefault();
        setBodyHeight(next);
        writeStoredOutlineHeight(next);
      }
    },
    [computeMaxHeight],
  );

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
        <div
          className="ce-outline-resizer"
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('outline.resizeAria')}
          aria-valuemin={MIN_OUTLINE_HEIGHT}
          aria-valuemax={FALLBACK_MAX_OUTLINE_HEIGHT}
          aria-valuenow={bodyHeight}
          title={t('outline.resizeTitle')}
          tabIndex={0}
          data-resizing={resizing ? 'true' : 'false'}
          onPointerDown={handleResizePointerDown}
          onDoubleClick={handleResizeDoubleClick}
          onKeyDown={handleResizeKeyDown}
        />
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
              <button
                type="button"
                className="ce-outline-action-btn"
                data-active={sortMode === 'name' ? 'true' : undefined}
                title={sortMode === 'name' ? t('outline.sortByPosition') : t('outline.sortByName')}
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
              <button
                type="button"
                className="ce-outline-action-btn"
                data-active={structureOnly ? 'true' : undefined}
                title={structureOnly ? t('outline.showAllSymbols') : t('outline.structureOnly')}
                aria-label={
                  structureOnly ? t('outline.showAllSymbols') : t('outline.structureOnly')
                }
                aria-pressed={structureOnly}
                onClick={handleToggleStructureOnly}
              >
                <Filter size={11.5} aria-hidden="true" />
              </button>
              {hasAnyChildren && (
                <button
                  type="button"
                  className="ce-outline-action-btn"
                  title={allCollapsed ? t('outline.expandAll') : t('outline.collapseAll')}
                  aria-label={allCollapsed ? t('outline.expandAll') : t('outline.collapseAll')}
                  onClick={handleToggleCollapseAll}
                >
                  {allCollapsed ? (
                    <ChevronsUpDown size={12} aria-hidden="true" />
                  ) : (
                    <ChevronsDownUp size={12} aria-hidden="true" />
                  )}
                </button>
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
                <div className="ce-outline-filter-wrap">
                  <div className="ce-outline-filter-shell">
                    <Search size={12} className="ce-outline-filter-icon" aria-hidden="true" />
                    <input
                      ref={filterInputRef}
                      type="text"
                      className="ce-outline-filter"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      onKeyDown={handleOutlineKeyDown}
                      placeholder={t('outline.filterPlaceholder')}
                      aria-label={t('outline.filterAria')}
                      aria-activedescendant={
                        safeActiveIndex >= 0 ? `ce-outline-opt-${safeActiveIndex}` : undefined
                      }
                      spellCheck={false}
                    />
                    {filter.length > 0 && (
                      <button
                        type="button"
                        className="ce-outline-filter-clear"
                        title={t('outline.clearFilter')}
                        aria-label={t('outline.clearFilter')}
                        onClick={() => {
                          setFilter('');
                          filterInputRef.current?.focus();
                        }}
                      >
                        <X size={11} aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={structureOnly}
                      className="ce-outline-structure-switch"
                      data-checked={structureOnly ? 'true' : 'false'}
                      title={
                        structureOnly ? t('outline.showAllSymbols') : t('outline.structureOnly')
                      }
                      aria-label={
                        structureOnly ? t('outline.showAllSymbols') : t('outline.structureOnly')
                      }
                      onClick={handleToggleStructureOnly}
                    >
                      <span className="ce-outline-structure-thumb" aria-hidden="true" />
                    </button>
                  </div>
                </div>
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
                  {visibleRows.map((row, idx) => {
                    const { symbol: sym } = row;
                    const badge = KIND_BADGE[sym.kind];
                    const isActive = idx === safeActiveIndex;
                    const paddingLeft = BASE_PADDING_PX + row.depth * INDENT_STEP_PX;

                    return (
                      <button
                        key={row.id}
                        id={`ce-outline-opt-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        data-active={isActive ? 'true' : undefined}
                        data-depth={row.depth}
                        data-structural={row.isStructural ? 'true' : 'false'}
                        data-unknown={row.isUnknown ? 'true' : undefined}
                        className="ce-outline-item"
                        style={{ paddingLeft: `${paddingLeft}px` }}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          setActiveIndex(idx);
                          onSelectSymbol(sym);
                        }}
                        title={t('outline.symbolTitle', { name: sym.name, line: sym.line })}
                      >
                        {row.depth > 0 &&
                          Array.from({ length: row.depth }, (_, level) => (
                            <span
                              key={level}
                              className="ce-outline-guide"
                              style={{ left: `${BASE_PADDING_PX + level * INDENT_STEP_PX + 6}px` }}
                              aria-hidden="true"
                            />
                          ))}

                        {row.hasChildren ? (
                          <span
                            role="button"
                            tabIndex={-1}
                            className="ce-outline-chevron"
                            aria-label={t('outline.toggleNode', { name: sym.name })}
                            onClick={(e) => handleChevronClick(e, row.id)}
                          >
                            {row.isExpanded ? (
                              <ChevronDown size={11} aria-hidden="true" />
                            ) : (
                              <ChevronRight size={11} aria-hidden="true" />
                            )}
                          </span>
                        ) : (
                          hasAnyChildren && (
                            <span className="ce-outline-chevron-spacer" aria-hidden="true" />
                          )
                        )}

                        <span className={`ce-outline-kind ${badge.cls}`} aria-hidden="true">
                          {badge.label}
                        </span>
                        <span className="ce-outline-name">{sym.name}</span>
                        <span className="ce-outline-line">{sym.line}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
