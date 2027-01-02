/**
 * @file 负责原生浏览器视图的单标签与多槽位（multi-slot）挂载、裁剪与隐藏逻辑。
 * @implementation 按宿主缩放裁剪原生网页，保留显式单格工具栏，过期多格布局退回单视图。
 * @updated 2027-01-02T13:10:26+08:00
 */
import type { DesktopBrowserLayout } from '#shared/desktop/browser.js';
import type { BrowserControllerOps, BrowserTab } from './types.mjs';

export function detachTabView(ops: BrowserControllerOps, tab: BrowserTab): void {
  if (!ops.store.visibleTabs.delete(tab)) return;
  if (!tab.owner.isDestroyed() && tab.owner.contentView.children.includes(tab.view)) {
    const contents = tab.view.webContents;
    const returnFocus = tab.owner.isFocused() && !contents.isDestroyed() && contents.isFocused();
    tab.owner.contentView.removeChildView(tab.view);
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
      rect: { x: number; y: number; width: number; height: number };
    }> = [];
    for (const slot of slots) {
      if (seen.has(slot.tabId)) continue;
      const tab = store.tabs.get(slot.tabId);
      if (!tab || tab.projectId !== projectId || !ops.ownsTab(tab)) continue;
      const clipped = clipSlotBounds(slot.bounds, zoom, containerRect);
      if (!clipped) continue;
      seen.add(slot.tabId);
      validSlots.push(slot);
      targets.push({ tab, rect: clipped });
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
          owner.contentView.addChildView(single.view);
          store.visibleTabs.add(single);
          ops.state(projectId, single);
        }
        single.view.setBounds(containerRect);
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
    for (const { tab, rect } of targets) {
      if (!ops.ownsTab(tab)) continue;
      if (!store.visibleTabs.has(tab)) {
        owner.contentView.addChildView(tab.view);
        store.visibleTabs.add(tab);
        mountedAny = true;
      }
      tab.view.setBounds(rect);
    }
    if (mountedAny) ops.state(projectId);
    return;
  }

  const tab = ops.getTab(projectId, 'visible', true);
  for (const existing of [...store.visibleTabs]) {
    if (existing !== tab) detachTabView(ops, existing);
  }
  ops.tabContents(tab);
  if (!store.visibleTabs.has(tab)) {
    owner.contentView.addChildView(tab.view);
    store.visibleTabs.add(tab);
    ops.state(projectId, tab);
  }
  tab.view.setBounds(containerRect);
}
