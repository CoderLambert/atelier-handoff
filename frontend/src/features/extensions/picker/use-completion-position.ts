/**
 * @file 跟踪输入框和视口，定位命令与引用菜单。
 * @implementation 在输入框上下选择可用空间，并随滚动、缩放及尺寸变化重算浮层位置。
 * @updated 2026-12-31T22:51:00+08:00
 */
import { useLayoutEffect, useState, type CSSProperties } from 'react';

export function useCompletionPosition(
  input: HTMLDivElement | null | undefined,
  open: boolean,
  isSlash: boolean,
) {
  const [position, setPosition] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    if (!open || !input) return;
    const anchor = isSlash ? (input.closest('.composer-box') ?? input) : input;
    function positionMenu() {
      const rect = anchor.getBoundingClientRect();
      const viewport = window.visualViewport;
      const leftEdge = viewport?.offsetLeft ?? 0;
      const topEdge = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const menuWidth = Math.max(
        0,
        Math.min(isSlash ? rect.width : Math.min(Math.max(rect.width, 320), 520), width - 32),
      );
      const above = rect.top - topEdge - 16;
      const below = topEdge + height - rect.bottom - 16;
      const openAbove = above >= Math.min(280, below);
      const maxHeight = Math.max(100, Math.min(isSlash ? 400 : 380, openAbove ? above : below));
      setPosition({
        width: menuWidth,
        left: Math.max(leftEdge + 16, Math.min(rect.left, leftEdge + width - menuWidth - 16)),
        maxHeight,
        top: openAbove ? 'auto' : rect.bottom + 8,
        bottom: openAbove ? window.innerHeight - rect.top + 8 : 'auto',
      });
    }
    positionMenu();
    window.addEventListener('resize', positionMenu, { passive: true });
    window.addEventListener('scroll', positionMenu, { capture: true, passive: true });
    window.visualViewport?.addEventListener('resize', positionMenu, { passive: true });
    window.visualViewport?.addEventListener('scroll', positionMenu, { passive: true });
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(positionMenu) : undefined;
    observer?.observe(anchor);
    return () => {
      window.removeEventListener('resize', positionMenu);
      window.removeEventListener('scroll', positionMenu, true);
      window.visualViewport?.removeEventListener('resize', positionMenu);
      window.visualViewport?.removeEventListener('scroll', positionMenu);
      observer?.disconnect();
    };
  }, [open, input, isSlash]);

  return position;
}
