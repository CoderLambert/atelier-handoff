/**
 * @file 负责原生浏览器视图的单标签与多槽位（multi-slot）挂载、裁剪与隐藏逻辑。
 * @implementation 滚动时仅裁剪父视图，保留网页尺寸并同步单格与分屏滚轮状态。
 * @updated 2027-01-02T13:58:27+08:00
 */
import type { DesktopBrowserLayout } from '#shared/desktop/browser.js';
import { defaultOffscreenBrowserBounds } from './types.mjs';
import type { BrowserControllerOps, BrowserTab } from './types.mjs';

export function detachTabView(ops: BrowserControllerOps, tab: BrowserTab): void {
  if (!ops.store.visibleTabs.delete(tab)) return;
  if (
    !tab.owner.isDestroyed() &&
    tab.owner.contentView.children.includes(tab.clipView ?? tab.view)
  ) {
    const contents = tab.view.webContents;
    const returnFocus = tab.owner.isFocused() && !contents.isDestroyed() && contents.isFocused();
    tab.owner.contentView.removeChildView(tab.clipView ?? tab.view);
    if (returnFocus && !tab.owner.webContents.isDestroyed()) tab.owner.webContents.focus();
  }
}

export function hideVisibleTabs(ops: BrowserControllerOps, projectId?: string): void {
  for (const tab of [...ops.store.visibleTabs]) {
    if (projectId === undefined || tab.projectId === projectId) {
      detachTabView(ops, tab);
    }
  }
}

export function clipSlotBounds(
  rect: NonNullable<DesktopBrowserLayout['bounds']>,
  zoom: number,
  clip: { x: number; y: number; width: number; height: number },
): { x: number; y: number; width: number; height: number } | undefined {
  const x = Math.max(clip.x, Math.round(rect.x * zoom));
  const y = Math.max(clip.y, Math.round(rect.y * zoom));
  const right = Math.min(clip.x + clip.width, Math.round((rect.x + rect.width) * zoom));
  const bottom = Math.min(clip.y + clip.height, Math.round((rect.y + rect.height) * zoom));
  const w = right - x;
  const h = bottom - y;
  if (w < 1 || h < 1) return undefined;
  return { x, y, width: w, height: h };
}

function fitTab(tab: BrowserTab, rect: NonNullable<DesktopBrowserLayout['bounds']>, clip = rect) {
  if (tab.clipView) {
    tab.clipView.setBounds(clip);
    rect = { ...rect, x: rect.x - clip.x, y: rect.y - clip.y };
  } else rect = clip;
  if (tab.geminiScale === undefined) {
    tab.view.setBounds(rect);
    return;
  }
  const { width, height } = defaultOffscreenBrowserBounds;
  const scale = Math.min(rect.width / width, rect.height / height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  if (scale !== tab.geminiScale) {
    tab.view.webContents.enableDeviceEmulation({
      screenPosition: 'desktop',
      deviceScaleFactor: 0,
      viewSize: { width, height },
      scale,
      screenSize: { width, height },
      viewPosition: { x: 0, y: 0 },
    });
    tab.geminiScale = scale;
  }
  tab.view.setBounds({
    x: rect.x + Math.floor((rect.width - w) / 2),
    y: rect.y + Math.floor((rect.height - h) / 2),
    width: w,
    height: h,
  });
}

export function showBrowserLayout(
  ops: BrowserControllerOps,
  { projectId, bounds, slots }: DesktopBrowserLayout,
): void {
  const { store } = ops;
  const owner = ops.hostWindow();
  if (ops.isProjectDisabled(projectId)) {
    if (store.publishedLayout?.projectId === projectId) store.publishedLayout = undefined;
    hideVisibleTabs(ops, projectId);
    return;
  }
  const wasGrid = (store.publishedLayout?.slots?.length ?? 0) > 1;
  store.publishedLayout = bounds
    ? { projectId, bounds, ...(slots !== undefined ? { slots } : {}) }
    : store.publishedLayout?.projectId === projectId
      ? undefined
      : store.publishedLayout;
  if (!bounds) {
    hideVisibleTabs(ops, projectId);
    return;
  }
  const [width, height] = owner.getContentSize();
  if (width === undefined || height === undefined) throw new Error('工作台窗口尺寸无效。');
  // Renderer rectangles use CSS pixels. Native views use the host's unzoomed coordinates.
  const zoom = owner.webContents.getZoomFactor();
  const containerRect = clipSlotBounds(bounds, zoom, { x: 0, y: 0, width, height });
  if (!containerRect) {
    hideVisibleTabs(ops, projectId);
    return;
  }

  if (slots !== undefined) {
    const seen = new Set<string>();
    const validSlots: typeof slots = [];
    const targets: Array<{
      tab: BrowserTab;
      clip: NonNullable<DesktopBrowserLayout['bounds']>;
      rect: { x: number; y: number; width: number; height: number };
    }> = [];
    for (const slot of slots) {
      if (seen.has(slot.tabId)) continue;
      const tab = store.tabs.get(slot.tabId);
      if (!tab || tab.projectId !== projectId || !ops.ownsTab(tab)) continue;
      const clipped = clipSlotBounds(slot.bounds, zoom, containerRect);

      seen.add(slot.tabId);
      validSlots.push(slot);
      if (!clipped) continue;
      const { x, y, width, height } = slot.bounds;
      targets.push({
        tab,
        clip: clipped,
        rect: {
          x: Math.round(x * zoom),
          y: Math.round(y * zoom),
          width: Math.min(8192, Math.round(width * zoom)),
          height: Math.min(8192, Math.round(height * zoom)),
        },
      });
    }
    if (validSlots.length !== slots.length && validSlots.length < 2) {
      if (store.publishedLayout?.projectId === projectId) {
        store.publishedLayout = { projectId, bounds };
      }
      if (validSlots.length === 1 && targets[0]) {
        const single = targets[0].tab;
        for (const existing of [...store.visibleTabs]) {
          if (existing !== single) detachTabView(ops, existing);
        }
        if (!store.visibleTabs.has(single)) {
          owner.contentView.addChildView(single.clipView ?? single.view);
          store.visibleTabs.add(single);
          ops.state(projectId, single);
        }
        fitTab(single, containerRect);
        if (wasGrid) ops.state(projectId);
        return;
      }
      hideVisibleTabs(ops, projectId);
      return;
    }
    if (store.publishedLayout?.projectId === projectId && validSlots.length !== slots.length) {
      store.publishedLayout = { projectId, bounds, slots: validSlots };
    }
    const targetTabs = new Set(targets.map((item) => item.tab));
    for (const existing of [...store.visibleTabs]) {
      if (!targetTabs.has(existing)) detachTabView(ops, existing);
    }
    let mountedAny = false;
    for (const { tab, rect, clip } of targets) {
      if (!ops.ownsTab(tab)) continue;
      if (!store.visibleTabs.has(tab)) {
        owner.contentView.addChildView(tab.clipView ?? tab.view);
        store.visibleTabs.add(tab);
        mountedAny = true;
      }
      fitTab(tab, rect, clip);
    }
    const isGrid = validSlots.length > 1;
    if (mountedAny || wasGrid !== isGrid) ops.state(projectId);
    return;
  }

  const tab = ops.getTab(projectId, 'visible', true);
  for (const existing of [...store.visibleTabs]) {
    if (existing !== tab) detachTabView(ops, existing);
  }
  ops.tabContents(tab);
  if (!store.visibleTabs.has(tab)) {
    owner.contentView.addChildView(tab.clipView ?? tab.view);
    store.visibleTabs.add(tab);
    ops.state(projectId, tab);
  }
  if (wasGrid) ops.state(projectId);
  fitTab(tab, containerRect);
}
