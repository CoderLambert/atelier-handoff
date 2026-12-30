/**
 * @file 渲染 Code Explorer IDE 单实例工作台的横向多文件标签栏与右键菜单。
 * @implementation 薄协调层：组合 TabItem、TabOverflowMenu、TabContextMenu 与历史前进后退/分屏操作按钮，遵循 WAI-ARIA tablist/menu 规范并保持全部既有导出与行为不变。
 * @updated 2026-12-29T23:45:00-08:00
 */
import type { DragEvent, KeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Columns2, Rows2, X } from 'lucide-react';
import type { EditorNavigationEntry } from '@atelier/plugin-sdk';
import type { DiagnosticCount } from './diagnostics-tree-counts';
import { computeTabDisambiguation, type EditorTabEntry } from './editor-tabs-store';
import { TabContextMenu, type TabContextMenuState } from './editor-tab-bar/TabContextMenu';
import { parseDraggedTab, TAB_DRAG_MIME, TabItem } from './editor-tab-bar/TabItem';
import { TabOverflowMenu } from './editor-tab-bar/TabOverflowMenu';
import { HostTooltip } from './host-ui-registry';
import { usePluginI18n } from './i18n';
import { shouldRenderTabBar, shouldShowTabBarOverflow } from './keyboard-navigation';
import { basename } from './types';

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
  const [menuOpen, setMenuOpen] = useState(false);
  const [dragOverBar, setDragOverBar] = useState(false);
  const [dragOverTabIdx, setDragOverTabIdx] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(null);
  const disambiguation = useMemo(() => computeTabDisambiguation(tabs.map((t) => t.path)), [tabs]);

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

  const registerTabRef = useCallback((path: string, el: HTMLButtonElement | null) => {
    if (el) tabRefs.current.set(path, el);
    else tabRefs.current.delete(path);
  }, []);

  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  const restoreTabFocus = useCallback((targetPath: string) => {
    tabRefs.current.get(targetPath)?.focus();
  }, []);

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

  const handleBarDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!onMoveTab || !event.dataTransfer.types.includes(TAB_DRAG_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDragOverBar(true);
  };

  const handleTabDragOver = (event: DragEvent<HTMLDivElement>, tabIdx: number) => {
    if (!onMoveTab || !event.dataTransfer.types.includes(TAB_DRAG_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDragOverBar(true);
    setDragOverTabIdx(tabIdx);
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
        {tabs.map((tab, tabIdx) => (
          <TabItem
            key={tab.path}
            tab={tab}
            tabIdx={tabIdx}
            active={tab.path === activePath}
            isDropTarget={dragOverTabIdx === tabIdx}
            dirHint={disambiguation.get(tab.path)}
            diag={diagnosticsByFile.get(tab.path)}
            groupId={groupId}
            draggable={Boolean(onMoveTab)}
            onRegisterRef={registerTabRef}
            onSelect={onSelectTab}
            onRequestClose={onRequestCloseTab}
            onDragOverTab={handleTabDragOver}
            onDropTab={handleBarDrop}
            onContextMenu={openTabContextMenu}
          />
        ))}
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
          <TabOverflowMenu
            tabCount={tabs.length}
            activePath={activePath}
            recentlyClosedCount={recentlyClosedCount}
            dirtyCount={dirtyCount}
            hasOtherCleanTabs={hasOtherCleanTabs}
            hasAnyCleanTabs={hasAnyCleanTabs}
            menuOpen={menuOpen}
            menuWrapRef={menuWrapRef}
            menuBtnRef={menuBtnRef}
            onToggleOpen={() => setMenuOpen((v) => !v)}
            onCloseMenu={() => setMenuOpen(false)}
            onReopenLastClosedTab={onReopenLastClosedTab}
            onSaveAllDirtyTabs={onSaveAllDirtyTabs}
            onCloseOtherTabs={onCloseOtherTabs}
            onCloseCleanTabs={onCloseCleanTabs}
          />
        )}

      {contextMenu && (
        <TabContextMenu
          contextMenu={contextMenu}
          tabs={tabs}
          pinnedPaths={pinnedPaths}
          hasAnyCleanTabs={hasAnyCleanTabs}
          onClose={closeContextMenu}
          onRestoreFocus={restoreTabFocus}
          onRequestCloseTab={onRequestCloseTab}
          onCloseOtherTabs={onCloseOtherTabs}
          onCloseTabsToRight={onCloseTabsToRight}
          onCloseCleanTabs={onCloseCleanTabs}
          onSplitRight={onSplitRight}
          onSplitDown={onSplitDown}
          onTogglePin={onTogglePin}
          onRevealInExplorer={onRevealInExplorer}
          onRevealInFileManager={onRevealInFileManager}
          onCopyRelativePath={onCopyRelativePath}
          onCopyName={onCopyName}
        />
      )}
    </div>
  );
}
