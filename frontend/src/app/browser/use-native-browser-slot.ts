/**
 * @file 监听桌面浏览器宿主槽位几何坐标与弹层矩形相交遮挡并通知主进程更新原生视图边界。
 * @implementation 滚动时同步原生视图完整位置，裁剪范围排除滚动条。
 * @updated 2027-01-02T13:55:57+08:00
 */
import { useEffect, type RefObject } from 'react';
import { workspaceLayoutEvent } from '../workspace/panels';
import {
  MAX_DESKTOP_BROWSER_LIVE_SLOTS,
  slotsEqual,
  type DesktopBrowserLayout,
  type DesktopBrowserSlot,
} from '@shared/desktop/browser';

export type BrowserBounds = DesktopBrowserLayout['bounds'];
export type BrowserSlotLayout = DesktopBrowserSlot;

export interface RectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const nativeBrowserOverlaySelector = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[data-slot="dialog-overlay"]',
  '[data-radix-popper-content-wrapper]',
].join(', ');

export function boundsEqual(previous: BrowserBounds | undefined, next: BrowserBounds): boolean {
  if (previous === next) return true;
  if (!previous || !next) return false;
  return (
    previous.x === next.x &&
    previous.y === next.y &&
    previous.width === next.width &&
    previous.height === next.height
  );
}

export function rectsIntersect(a: RectLike, b: RectLike): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function isOverlayOccludingSlot(
  slotRect: RectLike,
  overlayRects: Iterable<RectLike>,
): boolean {
  if (slotRect.width <= 0 || slotRect.height <= 0) return false;
  for (const overlayRect of overlayRects) {
    if (rectsIntersect(slotRect, overlayRect)) return true;
  }
  return false;
}

export function observeNativeBrowserSlot(
  slot: HTMLDivElement,
  send: (bounds: BrowserBounds, slots?: BrowserSlotLayout[]) => void,
): () => void {
  let lastBounds: BrowserBounds | undefined;
  let lastSlots: BrowserSlotLayout[] | undefined;
  let frame: number | undefined;
  let overlays = new Set<Element>();

  function publish(bounds: BrowserBounds, slots?: BrowserSlotLayout[]) {
    if (boundsEqual(lastBounds, bounds) && slotsEqual(lastSlots, slots)) return;
    lastBounds = bounds;
    lastSlots = slots;
    send(bounds, slots);
  }

  function collectChildSlots(): BrowserSlotLayout[] | undefined {
    const nodes = slot.querySelectorAll<HTMLElement>('[data-live-slot-tab-id]');
    if (nodes.length === 0) return undefined;
    const collected: BrowserSlotLayout[] = [];
    for (const node of nodes) {
      const tabId = node.dataset.liveSlotTabId;
      if (!tabId) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        collected.push({
          tabId,
          bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        });
      }
      if (collected.length >= MAX_DESKTOP_BROWSER_LIVE_SLOTS) break;
    }
    return collected.length > 0 ? collected : undefined;
  }

  function schedule() {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      if (document.hidden) {
        publish(null, undefined);
        return;
      }
      const { x, y, width: outerWidth, height: outerHeight } = slot.getBoundingClientRect();
      const width = slot.clientWidth || outerWidth;
      const height = slot.clientHeight || outerHeight;
      if (width <= 0 || height <= 0) {
        publish(null, undefined);
        return;
      }
      const slotRect: RectLike = { x, y, width, height };
      const occluded = isOverlayOccludingSlot(
        slotRect,
        [...overlays].map((overlay) => overlay.getBoundingClientRect()),
      );
      if (occluded) {
        publish(null, undefined);
        return;
      }
      publish(slotRect, collectChildSlots());
    });
  }

  const sizes = new ResizeObserver(schedule);
  sizes.observe(slot);
  if (slot.parentElement) sizes.observe(slot.parentElement);

  // Track style/class changes ONLY on mounted overlay elements (e.g., Radix Popper post-mount transform).
  const overlayPositionMutations = new MutationObserver(schedule);

  function updateOverlays() {
    const next = new Set(
      [...document.querySelectorAll(nativeBrowserOverlaySelector)].filter(
        (overlay) => !overlay.contains(slot),
      ),
    );
    for (const overlay of overlays) if (!next.has(overlay)) sizes.unobserve(overlay);
    for (const overlay of next) if (!overlays.has(overlay)) sizes.observe(overlay);
    overlays = next;

    overlayPositionMutations.disconnect();
    for (const overlay of overlays) {
      overlayPositionMutations.observe(overlay, {
        attributes: true,
        attributeFilter: ['style', 'class'],
      });
    }
    schedule();
  }

  function containsOverlay(node: Node) {
    return (
      node instanceof Element &&
      (node.matches(nativeBrowserOverlaySelector) ||
        Boolean(node.querySelector(nativeBrowserOverlaySelector)))
    );
  }

  const mutations = new MutationObserver((records) => {
    const overlayChanged = records.some((record) =>
      record.type === 'childList'
        ? [...record.addedNodes, ...record.removedNodes].some(containsOverlay)
        : record.target instanceof Element &&
          (record.target.matches(nativeBrowserOverlaySelector) ||
            (record.attributeName === 'role' &&
              (record.oldValue === 'dialog' || record.oldValue === 'alertdialog')) ||
            (record.attributeName === 'data-slot' && record.oldValue === 'dialog-overlay')),
    );
    if (overlayChanged) updateOverlays();
  });

  mutations.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['role', 'data-state', 'data-slot'],
    attributeOldValue: true,
  });

  function onScroll(event: Event) {
    const target = event.target;
    if (
      target === window ||
      overlays.size > 0 ||
      (target instanceof Node && target.contains(slot))
    ) {
      schedule();
    }
  }

  const slotChildrenMutations = new MutationObserver(schedule);
  slotChildrenMutations.observe(slot, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-live-slot-tab-id', 'data-grid', 'data-maximized'],
  });

  function onVisibilityChange() {
    if (document.hidden) publish(null, undefined);
    else schedule();
  }

  window.addEventListener(workspaceLayoutEvent, schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', onScroll, true);
  document.addEventListener('visibilitychange', onVisibilityChange);
  updateOverlays();

  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    sizes.disconnect();
    slotChildrenMutations.disconnect();
    overlayPositionMutations.disconnect();
    mutations.disconnect();
    window.removeEventListener(workspaceLayoutEvent, schedule);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('scroll', onScroll, true);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (lastBounds) publish(null, undefined);
  };
}

export function useNativeBrowserSlot(
  slotRef: RefObject<HTMLDivElement | null>,
  projectId: string,
  bridge: Pick<NonNullable<Window['atelierDesktop']>, 'layout'> | undefined,
): void {
  useEffect(() => {
    const element = slotRef.current;
    if (!bridge || !element) return;
    return observeNativeBrowserSlot(element, (bounds, slots) =>
      bridge.layout(projectId, bounds, slots),
    );
  }, [bridge, projectId, slotRef]);
}
