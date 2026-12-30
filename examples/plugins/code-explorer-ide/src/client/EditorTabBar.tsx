/**
 * @file 渲染 Code Explorer IDE 单实例工作台的横向多文件标签栏与右键菜单。
 * @implementation 遵循 DESIGN.md Operate 模式与 WAI-ARIA tablist/menu 规范，支持同名文件父目录消歧、键盘左右切换、中键关闭、未保存脏圆点、文件级诊断指示，以及 Portal 右键菜单（关闭其他/右侧/已保存、置顶、定位文件树、系统文件管理器显示、复制路径/名称）。
 * @updated 2026-12-29T22:45:00-08:00
 */
import type { DragEvent, KeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  Copy,
  Crosshair,
  FileCode2,
  FileType,
  FolderOpen,
  Lock,
  MoreHorizontal,
  Pin,
  Rows2,
  X,
} from 'lucide-react';
import type { DiagnosticCount } from './diagnostics-tree-counts';
import type { EditorNavigationEntry } from '@atelier/plugin-sdk';
import { computeTabDisambiguation, type EditorTabEntry } from './editor-tabs-store';
import { usePluginI18n } from './i18n';
import { shouldRenderTabBar, shouldShowTabBarOverflow } from './keyboard-navigation';
import { basename, fileAccentClass, PLUGIN_ID } from './types';
import { HostTooltip } from './host-ui-registry';
export interface EditorTabBarProps {
  readonly tabs: readonly EditorTabEntry[];
  readonly activePath: string | null;
  readonly diagnosticsByFile: ReadonlyMap<string, DiagnosticCount>;
  readonly pinnedPaths?: readonly string[];
  readonly onSelectTab: (filePath: string) => void;
  readonly onRequestCloseTab: (filePath: string) => void;
  readonly onCloseOtherTabs?: (keepPath: string) => void;
  readonly onCloseTabsToRight?: (anchorPath: string) => void;
  readonly onCloseCleanTabs?: () => void;
  readonly onTogglePin?: (filePath: string) => void;
  readonly onRevealInExplorer?: (filePath: string) => void;
  readonly onRevealInFileManager?: (filePath: string) => void;
  readonly onCopyRelativePath?: (filePath: string) => void;
  readonly onCopyName?: (filePath: string) => void;
  readonly backTarget?: EditorNavigationEntry | null;
  readonly forwardTarget?: EditorNavigationEntry | null;
  readonly onNavigateBack?: () => void;
  readonly onNavigateForward?: () => void;
  readonly recentlyClosedCount?: number;
  readonly onReopenLastClosedTab?: () => void;
  readonly dirtyCount?: number;
  readonly onSaveAllDirtyTabs?: () => void;
  readonly groupId?: string;
  readonly isSplit?: boolean;
  readonly isActiveGroup?: boolean;
  readonly onSplitRight?: (filePath?: string) => void;
  readonly onSplitDown?: (filePath?: string) => void;
  readonly onCloseGroup?: () => void;
  readonly onMoveTab?: (fromGroupId: string, filePath: string, targetIndex?: number) => void;
}
const TAB_DRAG_MIME = 'application/x-atelier-editor-tab';
interface TabContextMenuState {
  readonly x: number;
  readonly y: number;
  readonly path: string;
}
export function EditorTabBar({
  tabs,
  activePath,
  diagnosticsByFile,
  pinnedPaths,
  onSelectTab,
  onRequestCloseTab,
  onCloseOtherTabs,
  onCloseTabsToRight,
  onCloseCleanTabs,
  onTogglePin,
  onRevealInExplorer,
  onRevealInFileManager,
  onCopyRelativePath,
  onCopyName,
  backTarget,
  forwardTarget,
  onNavigateBack,
  onNavigateForward,
  recentlyClosedCount = 0,
  onReopenLastClosedTab,
  dirtyCount = 0,
  onSaveAllDirtyTabs,
  groupId = 'group-1',
  isSplit = false,
  isActiveGroup = true,
  onSplitRight,
  onSplitDown,
  onCloseGroup,
  onMoveTab,
}: EditorTabBarProps) {
  const { t } = usePluginI18n();
  const tabRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dragOverBar, setDragOverBar] = useState(false);
  const [dragOverTabIdx, setDragOverTabIdx] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(null);
  const [menuPos, setMenuPos] = useState<{ readonly left: number; readonly top: number } | null>(
    null,
  );
  const disambiguation = useMemo(() => computeTabDisambiguation(tabs.map((t) => t.path)), [tabs]);
  const portalRoot = typeof document !== 'undefined' ? document.body : null;
  useEffect(() => {
    if (!activePath) return;
    tabRefs.current.get(activePath)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activePath]);
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setMenuOpen(false);
        menuBtnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);
  useEffect(() => {
    if (!contextMenu) return;
    const targetPath = contextMenu.path;
    const restoreFocus = () => {
      tabRefs.current.get(targetPath)?.focus();
    };
    const getItems = () =>
      Array.from(
        contextMenuRef.current?.querySelectorAll<HTMLButtonElement>(
          '[role="menuitem"]:not([disabled])',
        ) ?? [],
      );
    const rafId = window.requestAnimationFrame(() => {
      getItems()[0]?.focus({ preventScroll: true });
    });
    const onMouseDown = (event: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) {
        setContextMenu(null);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setContextMenu(null);
        restoreFocus();
        return;
      }
      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Home' ||
        event.key === 'End'
      ) {
        const items = getItems();
        if (items.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const activeIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        let nextIdx = 0;
        if (event.key === 'ArrowDown') {
          nextIdx = activeIdx >= 0 ? (activeIdx + 1) % items.length : 0;
        } else if (event.key === 'ArrowUp') {
          nextIdx =
            activeIdx >= 0 ? (activeIdx - 1 + items.length) % items.length : items.length - 1;
        } else if (event.key === 'End') {
          nextIdx = items.length - 1;
        }
        items[nextIdx]?.focus({ preventScroll: true });
      }
    };
    const onScroll = () => setContextMenu(null);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScroll);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScroll);
    };
  }, [contextMenu]);

  useLayoutEffect(() => {
    if (!contextMenu) {
      setMenuPos(null);
      return;
    }
    const el = contextMenuRef.current;
    const pad = 8;
    const width = el?.offsetWidth || 220;
    const height = el?.offsetHeight || 280;
    const left = Math.max(pad, Math.min(contextMenu.x, window.innerWidth - width - pad));
    const top = Math.max(pad, Math.min(contextMenu.y, window.innerHeight - height - pad));
    setMenuPos({ left, top });
  }, [contextMenu]);

  if (
    !shouldRenderTabBar({
      tabCount: tabs.length,
      hasBack: Boolean(backTarget),
      hasForward: Boolean(forwardTarget),
      recentlyClosedCount,
    })
  ) {
    return null;
  }

  const hasOtherCleanTabs = Boolean(
    activePath && tabs.some((tab) => tab.path !== activePath && !tab.isDirty),
  );
  const hasAnyCleanTabs = tabs.some((tab) => !tab.isDirty);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const idx = tabs.findIndex((tab) => tab.path === activePath);
    if (idx < 0) return;
    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = tabs.length - 1;

    if (nextIdx !== null) {
      event.preventDefault();
      const target = tabs[nextIdx];
      if (target) {
        onSelectTab(target.path);
        tabRefs.current.get(target.path)?.focus();
      }
    }
  };
  const openTabContextMenu = (event: ReactMouseEvent, tabPath: string) => {
    event.preventDefault();
    event.stopPropagation();
    setMenuOpen(false);
    setContextMenu({ x: event.clientX, y: event.clientY, path: tabPath });
  };

  const backTooltip = backTarget
    ? t('editor.navBackWithTarget', { target: `${basename(backTarget.path)}:${backTarget.line}` })
    : t('editor.navBack');
  const forwardTooltip = forwardTarget
    ? t('editor.navForwardWithTarget', {
        target: `${basename(forwardTarget.path)}:${forwardTarget.line}`,
      })
    : t('editor.navForward');

  const parseDraggedTab = (
    event: DragEvent,
  ): { readonly groupId: string; readonly path: string } | null => {
    const raw = event.dataTransfer.getData(TAB_DRAG_MIME);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { readonly groupId?: unknown; readonly path?: unknown };
      if (typeof parsed.groupId === 'string' && typeof parsed.path === 'string' && parsed.path) {
        return { groupId: parsed.groupId, path: parsed.path };
      }
    } catch {
      return null;
    }
    return null;
  };

  const handleBarDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!onMoveTab || !event.dataTransfer.types.includes(TAB_DRAG_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDragOverBar(true);
  };
  const handleBarDrop = (event: DragEvent<HTMLDivElement>, targetIndex?: number) => {
    setDragOverBar(false);
    setDragOverTabIdx(null);
    if (!onMoveTab) return;
    const dragged = parseDraggedTab(event);
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();
    onMoveTab(dragged.groupId, dragged.path, targetIndex);
  };

  return (
    <div
      className={dragOverBar ? 'ce-editor-tabs-bar ce-tab-drop-target' : 'ce-editor-tabs-bar'}
      data-active-group={isActiveGroup ? 'true' : 'false'}
      onDragOver={handleBarDragOver}
      onDragLeave={() => {
        setDragOverBar(false);
        setDragOverTabIdx(null);
      }}
      onDrop={(e) => handleBarDrop(e)}
    >
      {(onNavigateBack || onNavigateForward) && (
        <div className="ce-nav-history-group" role="group" aria-label={t('editor.navBack')}>
          <HostTooltip content={backTooltip}>
            <button
              type="button"
              className="ce-icon-btn ce-nav-history-btn"
              disabled={!backTarget}
              aria-label={backTooltip}
              onClick={() => onNavigateBack?.()}
            >
              <ArrowLeft size={13} aria-hidden="true" />
            </button>
          </HostTooltip>
          <HostTooltip content={forwardTooltip}>
            <button
              type="button"
              className="ce-icon-btn ce-nav-history-btn"
              disabled={!forwardTarget}
              aria-label={forwardTooltip}
              onClick={() => onNavigateForward?.()}
            >
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </HostTooltip>
        </div>
      )}
      <div
        className="ce-editor-tabs"
        role="tablist"
        aria-label="Open files"
        onKeyDown={handleKeyDown}
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
            e.currentTarget.scrollLeft += e.deltaY;
          }
        }}
      >
        {tabs.map((tab, tabIdx) => {
          const active = tab.path === activePath;
          const name = basename(tab.path);
          const dirHint = disambiguation.get(tab.path);
          const isExternalReadOnly = tab.path.startsWith('@external/');
          const diag = diagnosticsByFile.get(tab.path);
          const hasError = (diag?.errors ?? 0) > 0;
          const hasWarning = !hasError && (diag?.warnings ?? 0) > 0;

          return (
            <div
              key={tab.path}
              role="presentation"
              className={
                dragOverTabIdx === tabIdx
                  ? 'ce-editor-tab-wrap ce-editor-tab-wrap--drop-before'
                  : 'ce-editor-tab-wrap'
              }
              data-active={active || undefined}
              data-dirty={tab.isDirty || undefined}
              draggable={Boolean(onMoveTab)}
              onDragStart={(e) => {
                if (!onMoveTab) return;
                e.dataTransfer.setData(TAB_DRAG_MIME, JSON.stringify({ groupId, path: tab.path }));
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (!onMoveTab || !e.dataTransfer.types.includes(TAB_DRAG_MIME)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setDragOverBar(true);
                setDragOverTabIdx(tabIdx);
              }}
              onDrop={(e) => handleBarDrop(e, tabIdx)}
              onContextMenu={(e) => openTabContextMenu(e, tab.path)}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onRequestCloseTab(tab.path);
                }
              }}
            >
              <HostTooltip content={tab.path}>
                <button
                  ref={(el) => {
                    if (el) tabRefs.current.set(tab.path, el);
                    else tabRefs.current.delete(tab.path);
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  className="ce-editor-tab"
                  onClick={() => onSelectTab(tab.path)}
                >
                  <FileCode2
                    size={12}
                    className={`ce-file-icon ${fileAccentClass(name)}`}
                    aria-hidden="true"
                  />
                  {isExternalReadOnly && (
                    <Lock size={11} className="ce-tab-readonly-icon" aria-label="Read-only" />
                  )}
                  <span className="ce-editor-tab-label">{name}</span>
                  {dirHint && <span className="ce-editor-tab-dir">{dirHint}</span>}
                  {!isExternalReadOnly && tab.isDirty && (
                    <HostTooltip content="Unsaved changes">
                      <span className="ce-tab-dirty-dot" aria-label="Unsaved" />
                    </HostTooltip>
                  )}
                  {hasError && (
                    <HostTooltip content={`${diag?.errors} errors`}>
                      <span className="ce-tab-diag ce-tab-diag--error">{diag?.errors}</span>
                    </HostTooltip>
                  )}
                  {hasWarning && (
                    <HostTooltip content={`${diag?.warnings} warnings`}>
                      <span className="ce-tab-diag ce-tab-diag--warning">{diag?.warnings}</span>
                    </HostTooltip>
                  )}
                </button>
              </HostTooltip>
              <HostTooltip content={`Close ${name}`}>
                <button
                  type="button"
                  className="ce-editor-tab-close"
                  aria-label={`Close ${name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestCloseTab(tab.path);
                  }}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </HostTooltip>
            </div>
          );
        })}
      </div>

      {(onSplitRight || onSplitDown || (isSplit && onCloseGroup)) && (
        <div className="ce-split-actions" role="group" aria-label={t('tabs.splitActions')}>
          {onSplitRight && (
            <HostTooltip content={t('tabs.splitRight')}>
              <button
                type="button"
                className="ce-icon-btn ce-split-action-btn"
                disabled={!activePath}
                aria-label={t('tabs.splitRight')}
                onClick={() => onSplitRight(activePath ?? undefined)}
              >
                <Columns2 size={13} aria-hidden="true" />
              </button>
            </HostTooltip>
          )}
          {onSplitDown && (
            <HostTooltip content={t('tabs.splitDown')}>
              <button
                type="button"
                className="ce-icon-btn ce-split-action-btn"
                disabled={!activePath}
                aria-label={t('tabs.splitDown')}
                onClick={() => onSplitDown(activePath ?? undefined)}
              >
                <Rows2 size={13} aria-hidden="true" />
              </button>
            </HostTooltip>
          )}
          {isSplit && onCloseGroup && (
            <HostTooltip content={t('tabs.closeGroup')}>
              <button
                type="button"
                className="ce-icon-btn ce-split-action-btn"
                aria-label={t('tabs.closeGroup')}
                onClick={() => onCloseGroup()}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </HostTooltip>
          )}
        </div>
      )}

      {shouldShowTabBarOverflow({
        tabCount: tabs.length,
        recentlyClosedCount,
        dirtyCount,
      }) &&
        (onCloseOtherTabs || onCloseCleanTabs || onReopenLastClosedTab || onSaveAllDirtyTabs) && (
          <div ref={menuWrapRef} className="ce-tabs-overflow">
            <HostTooltip content={`Tab actions (${tabs.length} open)`}>
              <button
                ref={menuBtnRef}
                type="button"
                className="ce-icon-btn"
                aria-label="Tab actions"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
              >
                <MoreHorizontal size={13} aria-hidden="true" />
              </button>
            </HostTooltip>
            {menuOpen && (
              <div className="ce-popover-menu" role="menu" aria-label="Tab actions">
                <div className="ce-popover-header">{`${tabs.length} open tabs`}</div>
                {onReopenLastClosedTab && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-popover-item"
                    disabled={recentlyClosedCount === 0}
                    onClick={() => {
                      onReopenLastClosedTab();
                      setMenuOpen(false);
                      menuBtnRef.current?.focus();
                    }}
                  >
                    {t('tabs.reopenClosed')}
                  </button>
                )}
                {onSaveAllDirtyTabs && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-popover-item"
                    disabled={dirtyCount === 0}
                    onClick={() => {
                      onSaveAllDirtyTabs();
                      setMenuOpen(false);
                      menuBtnRef.current?.focus();
                    }}
                  >
                    {t('tabs.saveAll')}
                  </button>
                )}
                {onCloseOtherTabs && activePath && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-popover-item"
                    disabled={!hasOtherCleanTabs}
                    onClick={() => {
                      onCloseOtherTabs(activePath);
                      setMenuOpen(false);
                      menuBtnRef.current?.focus();
                    }}
                  >
                    {t('tabs.closeOthers')}
                  </button>
                )}
                {onCloseCleanTabs && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-popover-item"
                    disabled={!hasAnyCleanTabs}
                    onClick={() => {
                      onCloseCleanTabs();
                      setMenuOpen(false);
                      menuBtnRef.current?.focus();
                    }}
                  >
                    {t('tabs.closeSaved')}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

      {contextMenu &&
        portalRoot &&
        (() => {
          const targetIdx = tabs.findIndex((item) => item.path === contextMenu.path);
          const hasOthers = tabs.some((item) => item.path !== contextMenu.path && !item.isDirty);
          const hasRightClean =
            targetIdx >= 0 && tabs.slice(targetIdx + 1).some((item) => !item.isDirty);
          const isExternal = contextMenu.path.startsWith('@external/');
          const isPinned = Boolean(pinnedPaths?.includes(contextMenu.path));

          return createPortal(
            <div data-plugin-id={PLUGIN_ID} className="ce-portal-layer">
              <div
                ref={contextMenuRef}
                role="menu"
                aria-label={t('tabs.menuAria')}
                className="ce-context-menu"
                style={{
                  left:
                    menuPos?.left ?? Math.max(8, Math.min(contextMenu.x, window.innerWidth - 220)),
                  top:
                    menuPos?.top ?? Math.max(8, Math.min(contextMenu.y, window.innerHeight - 280)),
                }}
              >
                <button
                  type="button"
                  role="menuitem"
                  className="ce-context-item"
                  onClick={() => {
                    onRequestCloseTab(contextMenu.path);
                    setContextMenu(null);
                  }}
                >
                  <X size={13} aria-hidden="true" />
                  <span>{t('tabs.close')}</span>
                </button>
                {onCloseOtherTabs && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-context-item"
                    disabled={!hasOthers}
                    onClick={() => {
                      onCloseOtherTabs(contextMenu.path);
                      setContextMenu(null);
                    }}
                  >
                    <span>{t('tabs.closeOthers')}</span>
                  </button>
                )}
                {onCloseTabsToRight && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-context-item"
                    disabled={!hasRightClean}
                    onClick={() => {
                      onCloseTabsToRight(contextMenu.path);
                      setContextMenu(null);
                    }}
                  >
                    <span>{t('tabs.closeToRight')}</span>
                  </button>
                )}
                {onCloseCleanTabs && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-context-item"
                    disabled={!hasAnyCleanTabs}
                    onClick={() => {
                      onCloseCleanTabs();
                      setContextMenu(null);
                    }}
                  >
                    <span>{t('tabs.closeSaved')}</span>
                  </button>
                )}
                {(onSplitRight || onSplitDown) && (
                  <>
                    <div className="ce-context-sep" role="separator" />
                    {onSplitRight && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() => {
                          onSplitRight(contextMenu.path);
                          setContextMenu(null);
                        }}
                      >
                        <Columns2 size={13} aria-hidden="true" />
                        <span>{t('tabs.splitRight')}</span>
                      </button>
                    )}
                    {onSplitDown && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() => {
                          onSplitDown(contextMenu.path);
                          setContextMenu(null);
                        }}
                      >
                        <Rows2 size={13} aria-hidden="true" />
                        <span>{t('tabs.splitDown')}</span>
                      </button>
                    )}
                  </>
                )}
                {!isExternal && (onTogglePin || onRevealInExplorer || onRevealInFileManager) && (
                  <>
                    <div className="ce-context-sep" role="separator" />
                    {onTogglePin && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() => {
                          onTogglePin(contextMenu.path);
                          setContextMenu(null);
                        }}
                      >
                        <Pin size={13} aria-hidden="true" />
                        <span>{isPinned ? t('tabs.unpin') : t('tabs.pin')}</span>
                      </button>
                    )}
                    {onRevealInExplorer && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() => {
                          onRevealInExplorer(contextMenu.path);
                          setContextMenu(null);
                        }}
                      >
                        <Crosshair size={13} aria-hidden="true" />
                        <span>{t('tabs.revealInExplorer')}</span>
                      </button>
                    )}
                    {onRevealInFileManager && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() => {
                          onRevealInFileManager(contextMenu.path);
                          setContextMenu(null);
                        }}
                      >
                        <FolderOpen size={13} aria-hidden="true" />
                        <span>{t('tabs.revealInFileManager')}</span>
                      </button>
                    )}
                  </>
                )}
                {(onCopyRelativePath || onCopyName) && (
                  <>
                    <div className="ce-context-sep" role="separator" />
                    {onCopyRelativePath && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() => {
                          onCopyRelativePath(contextMenu.path);
                          setContextMenu(null);
                        }}
                      >
                        <Copy size={13} aria-hidden="true" />
                        <span>{t('tabs.copyRelativePath')}</span>
                      </button>
                    )}
                    {onCopyName && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() => {
                          onCopyName(contextMenu.path);
                          setContextMenu(null);
                        }}
                      >
                        <FileType size={13} aria-hidden="true" />
                        <span>{t('tabs.copyName')}</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>,
            portalRoot,
          );
        })()}
    </div>
  );
}
