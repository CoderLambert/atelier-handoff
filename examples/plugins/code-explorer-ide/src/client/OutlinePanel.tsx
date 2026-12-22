/**
 * @file Code Explorer IDE 侧栏底部可折叠、可上下拖拽调整高度的代码大纲（Outline）面板。
 * @implementation 优先通过宿主 LSP documentSymbol 并在不可用时回退正则提取当前激活文件的符号，支持轻量筛选、一键跳转与顶部拖拽/键盘调整面板高度。
 * @updated 2026-12-22T13:15:00-08:00
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { ChevronDown, ChevronRight, ListTree } from 'lucide-react';
import { usePluginI18n } from './i18n';
import { focusMonacoEditorInput, resolveListNavigationKey } from './keyboard-navigation';
import {
  extractDocumentSymbols,
  mapLspDocumentSymbolsToOutline,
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
const DEFAULT_OUTLINE_HEIGHT = 220;
const MIN_OUTLINE_HEIGHT = 80;
const FALLBACK_MAX_OUTLINE_HEIGHT = 520;
const KEYBOARD_RESIZE_STEP = 24;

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

const KIND_BADGE: Record<OutlineSymbolKind, { readonly label: string; readonly cls: string }> = {
  function: { label: 'fn', cls: 'ce-outline-kind--fn' },
  method: { label: 'm', cls: 'ce-outline-kind--fn' },
  class: { label: 'C', cls: 'ce-outline-kind--cls' },
  interface: { label: 'I', cls: 'ce-outline-kind--iface' },
  type: { label: 'T', cls: 'ce-outline-kind--iface' },
  enum: { label: 'E', cls: 'ce-outline-kind--cls' },
  const: { label: 'v', cls: 'ce-outline-kind--const' },
  heading: { label: '#', cls: 'ce-outline-kind--heading' },
  property: { label: 'p', cls: 'ce-outline-kind--const' },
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

  const filteredSymbols = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return allSymbols;
    return allSymbols.filter((sym) => sym.name.toLowerCase().includes(q));
  }, [allSymbols, filter]);

  const safeActiveIndex =
    filteredSymbols.length > 0
      ? Math.min(Math.max(activeIndex, 0), filteredSymbols.length - 1)
      : -1;

  useEffect(() => {
    setActiveIndex(0);
  }, [filter, activePath]);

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
      const nav = resolveListNavigationKey(event.key, safeActiveIndex, filteredSymbols.length);
      if (nav.action === 'move') {
        event.preventDefault();
        setActiveIndex(nav.nextIndex);
      } else if (nav.action === 'select') {
        const target = filteredSymbols[nav.nextIndex];
        if (target) {
          event.preventDefault();
          onSelectSymbol(target);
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
    [filter, filteredSymbols, onSelectSymbol, safeActiveIndex],
  );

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

      <button
        type="button"
        className="ce-outline-header"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span className="ce-outline-header-left">
          {expanded ? (
            <ChevronDown size={12} aria-hidden="true" />
          ) : (
            <ChevronRight size={12} aria-hidden="true" />
          )}
          <ListTree size={12} aria-hidden="true" />
          <span>{t('outline.title')}</span>
        </span>
        {allSymbols.length > 0 && (
          <span className="ce-outline-count">
            {t('outline.count', { count: allSymbols.length })}
          </span>
        )}
      </button>

      {expanded && (
        <div className="ce-outline-body" style={{ height: `${bodyHeight}px` }}>
          {!activePath ? (
            <div className="ce-outline-empty">{t('outline.noActiveFile')}</div>
          ) : (
            <>
              {(allSymbols.length > 0 || filter.trim().length > 0) && (
                <div className="ce-outline-filter-wrap">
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
                </div>
              )}
              {filteredSymbols.length === 0 ? (
                <div className="ce-outline-empty">{t('outline.empty')}</div>
              ) : (
                <div
                  ref={listRef}
                  className="ce-outline-list"
                  role="listbox"
                  aria-label={t('outline.title')}
                  onKeyDown={handleOutlineKeyDown}
                >
                  {filteredSymbols.map((sym, idx) => {
                    const badge = KIND_BADGE[sym.kind];
                    const isActive = idx === safeActiveIndex;
                    return (
                      <button
                        key={`${sym.line}:${sym.name}:${idx}`}
                        id={`ce-outline-opt-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        data-active={isActive ? 'true' : undefined}
                        className="ce-outline-item"
                        style={{ paddingLeft: `${8 + sym.depth * 12}px` }}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          setActiveIndex(idx);
                          onSelectSymbol(sym);
                        }}
                        title={t('outline.symbolTitle', { name: sym.name, line: sym.line })}
                      >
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
