/**
 * @file EditorTabBar 的 Portal 右键菜单组件与键盘导航定位逻辑。
 * @implementation 从 EditorTabBar 拆离上下文菜单渲染与视口边界防溢出定位，支持关闭/拆分/置顶/定位文件树/复制路径等操作。
 * @updated 2026-12-29T23:45:00-08:00
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Columns2, Copy, Crosshair, FileType, FolderOpen, Pin, Rows2, X } from 'lucide-react';
import type { EditorTabEntry } from '../editor-tabs-store';
import { usePluginI18n } from '../i18n';
import { PLUGIN_ID } from '../types';

export interface TabContextMenuState {
  readonly x: number;
  readonly y: number;
  readonly path: string;
}

export interface TabContextMenuProps {
  readonly contextMenu: TabContextMenuState;
  readonly tabs: readonly EditorTabEntry[];
  readonly pinnedPaths?: readonly string[];
  readonly hasAnyCleanTabs: boolean;
  readonly onClose: () => void;
  readonly onRestoreFocus: (targetPath: string) => void;
  readonly onRequestCloseTab: (filePath: string) => void;
  readonly onCloseOtherTabs?: (keepPath: string) => void;
  readonly onCloseTabsToRight?: (anchorPath: string) => void;
  readonly onCloseCleanTabs?: () => void;
  readonly onSplitRight?: (filePath?: string) => void;
  readonly onSplitDown?: (filePath?: string) => void;
  readonly onTogglePin?: (filePath: string) => void;
  readonly onRevealInExplorer?: (filePath: string) => void;
  readonly onRevealInFileManager?: (filePath: string) => void;
  readonly onCopyRelativePath?: (filePath: string) => void;
  readonly onCopyName?: (filePath: string) => void;
}

export function TabContextMenu({
  contextMenu,
  tabs,
  pinnedPaths,
  hasAnyCleanTabs,
  onClose,
  onRestoreFocus,
  onRequestCloseTab,
  onCloseOtherTabs,
  onCloseTabsToRight,
  onCloseCleanTabs,
  onSplitRight,
  onSplitDown,
  onTogglePin,
  onRevealInExplorer,
  onRevealInFileManager,
  onCopyRelativePath,
  onCopyName,
}: TabContextMenuProps) {
  const { t } = usePluginI18n();
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<{ readonly left: number; readonly top: number } | null>(
    null,
  );
  const portalRoot = typeof document !== 'undefined' ? document.body : null;

  useEffect(() => {
    const targetPath = contextMenu.path;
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
        onClose();
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        onRestoreFocus(targetPath);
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
    const onScroll = () => onClose();
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScroll);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScroll);
    };
  }, [contextMenu, onClose, onRestoreFocus]);

  useLayoutEffect(() => {
    const el = contextMenuRef.current;
    const pad = 8;
    const width = el?.offsetWidth || 220;
    const height = el?.offsetHeight || 280;
    const left = Math.max(pad, Math.min(contextMenu.x, window.innerWidth - width - pad));
    const top = Math.max(pad, Math.min(contextMenu.y, window.innerHeight - height - pad));
    setMenuPos({ left, top });
  }, [contextMenu]);

  if (!portalRoot) return null;

  const targetIdx = tabs.findIndex((item) => item.path === contextMenu.path);
  const hasOthers = tabs.some((item) => item.path !== contextMenu.path && !item.isDirty);
  const hasRightClean = targetIdx >= 0 && tabs.slice(targetIdx + 1).some((item) => !item.isDirty);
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
          left: menuPos?.left ?? Math.max(8, Math.min(contextMenu.x, window.innerWidth - 220)),
          top: menuPos?.top ?? Math.max(8, Math.min(contextMenu.y, window.innerHeight - 280)),
        }}
      >
        <button
          type="button"
          role="menuitem"
          className="ce-context-item"
          onClick={() => {
            onRequestCloseTab(contextMenu.path);
            onClose();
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
              onClose();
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
              onClose();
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
              onClose();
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
                  onClose();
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
                  onClose();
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
                  onClose();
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
                  onClose();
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
                  onClose();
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
                  onClose();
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
                  onClose();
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
}
