/**
 * @file 文件树右键菜单定位、焦点陷阱与键盘导航 Hook。
 * @implementation 处理右键菜单视口边界钳制、箭头键/Home/End/Escape 导航以及点击外部或滚动关闭逻辑。
 * @updated 2026-12-27T02:40:00-06:00
 */
import type {
  Dispatch,
  MouseEvent as ReactMouseEvent,
  MutableRefObject,
  SetStateAction,
} from 'react';
import { useCallback, useEffect, useLayoutEffect } from 'react';
import type { ContextMenuState } from './types';

export interface UseFileTreeContextMenuStateOptions {
  readonly contextMenu: ContextMenuState | null;
  readonly setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
  readonly contextMenuRef: MutableRefObject<HTMLDivElement | null>;
  readonly rowRefs: MutableRefObject<Map<string, HTMLElement>>;
  readonly lastTriggerPathRef: MutableRefObject<string | null>;
  readonly selectionAnchorRef: MutableRefObject<string | null>;
  readonly setFocusedPath: Dispatch<SetStateAction<string | null>>;
  readonly setSelectedPaths: Dispatch<SetStateAction<ReadonlySet<string>>>;
  readonly focusTreeRow: (targetPath: string | null) => void;
}

export function useFileTreeContextMenuState({
  contextMenu,
  setContextMenu,
  contextMenuRef,
  rowRefs,
  lastTriggerPathRef,
  selectionAnchorRef,
  setFocusedPath,
  setSelectedPaths,
  focusTreeRow,
}: UseFileTreeContextMenuStateOptions) {
  useLayoutEffect(() => {
    if (!contextMenu || !contextMenuRef.current || typeof window === 'undefined') return;
    const el = contextMenuRef.current;
    el.style.maxHeight = `${Math.max(120, window.innerHeight - 16)}px`;
    const rect = el.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    const clampedX = Math.max(8, Math.min(contextMenu.x, maxX));
    const clampedY = Math.max(8, Math.min(contextMenu.y, maxY));
    el.style.left = `${clampedX}px`;
    el.style.top = `${clampedY}px`;
  }, [contextMenu, contextMenuRef]);

  useEffect(() => {
    if (!contextMenu) return;
    const rafId = window.requestAnimationFrame(() => {
      const firstItem =
        contextMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
      firstItem?.focus({ preventScroll: true });
    });
    const closeMenu = (restoreFocus: boolean) => {
      setContextMenu(null);
      if (restoreFocus && lastTriggerPathRef.current) {
        focusTreeRow(lastTriggerPathRef.current);
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) {
        closeMenu(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeMenu(true);
        return;
      }
      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Home' ||
        event.key === 'End'
      ) {
        const items = Array.from(
          contextMenuRef.current?.querySelectorAll<HTMLButtonElement>(
            '[role="menuitem"]:not([disabled])',
          ) ?? [],
        );
        if (items.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const activeIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        let nextIdx = 0;
        if (event.key === 'Home') nextIdx = 0;
        else if (event.key === 'End') nextIdx = items.length - 1;
        else if (event.key === 'ArrowDown')
          nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % items.length;
        else nextIdx = activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
        items[nextIdx]?.focus({ preventScroll: true });
      }
    };
    const onViewportChange = () => closeMenu(false);
    const onScroll = (event: Event) => {
      const target = event.target;
      // Ignore scrolling inside the context menu itself (e.g. when viewport-clamped near bottom)
      if (target instanceof Node && contextMenuRef.current?.contains(target)) return;
      // Ignore unrelated scrollable panes (e.g. streaming Agent chat sidebar)
      if (target instanceof HTMLElement && contextMenu.targetPath) {
        const rowEl = rowRefs.current.get(contextMenu.targetPath);
        if (rowEl && !target.contains(rowEl)) return;
      }
      closeMenu(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [contextMenu, contextMenuRef, focusTreeRow, lastTriggerPathRef, rowRefs, setContextMenu]);

  const openContextMenu = useCallback(
    (event: ReactMouseEvent, targetPath: string, isDirectory: boolean, isRoot = false) => {
      event.preventDefault();
      event.stopPropagation();
      if (!isRoot && targetPath) {
        setFocusedPath(targetPath);
        lastTriggerPathRef.current = targetPath;
        setSelectedPaths((prev) => {
          if (prev.has(targetPath) && prev.size > 1) return prev;
          selectionAnchorRef.current = targetPath;
          return new Set([targetPath]);
        });
      } else if (isRoot) {
        setSelectedPaths(new Set());
      }
      const menuWidth = 232;
      const menuHeight = isRoot ? 260 : isDirectory ? 460 : 560;
      const x = Math.max(
        8,
        Math.min(
          event.clientX,
          (typeof window !== 'undefined' ? window.innerWidth : 1024) - menuWidth - 8,
        ),
      );
      const y = Math.max(
        8,
        Math.min(
          event.clientY,
          (typeof window !== 'undefined' ? window.innerHeight : 768) - menuHeight - 8,
        ),
      );
      setContextMenu({ x, y, targetPath, isDirectory, isRoot });
    },
    [lastTriggerPathRef, selectionAnchorRef, setContextMenu, setFocusedPath, setSelectedPaths],
  );

  return { openContextMenu };
}
