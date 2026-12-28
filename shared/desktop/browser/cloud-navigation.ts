/**
 * @file 提供桌面浏览器多槽位网格选择与云端会话 URL 导航纯函数。
 * @implementation 封装槽位比较、兼容多账号路径的空闲默认页识别、云端会话 URL/短 ID 提取与标签页定位策略。
 * @updated 2026-12-28T09:45:00Z
 */
import { MAX_DESKTOP_BROWSER_LIVE_SLOTS, type DesktopBrowserSlot } from './state.js';

export function slotsEqual(
  previous: readonly DesktopBrowserSlot[] | undefined,
  next: readonly DesktopBrowserSlot[] | undefined,
): boolean {
  if (previous === next) return true;
  if (!previous || !next || previous.length !== next.length) return false;
  for (let i = 0; i < previous.length; i += 1) {
    const a = previous[i];
    const b = next[i];
    if (!a || !b) return false;
    if (
      a.tabId !== b.tabId ||
      a.bounds.x !== b.bounds.x ||
      a.bounds.y !== b.bounds.y ||
      a.bounds.width !== b.bounds.width ||
      a.bounds.height !== b.bounds.height
    ) {
      return false;
    }
  }
  return true;
}

export function selectLiveGridTabs<T extends { id: string }>(
  tabs: readonly T[],
  activeTabId: string | null | undefined,
  maxSlots: number,
): T[] {
  const limit = Math.max(1, Math.min(MAX_DESKTOP_BROWSER_LIVE_SLOTS, maxSlots));
  if (tabs.length <= limit) return [...tabs];
  const base = tabs.slice(0, limit);
  if (!activeTabId || base.some((tab) => tab.id === activeTabId)) return base;
  const active = tabs.find((tab) => tab.id === activeTabId);
  if (!active) return base;
  return [...base.slice(0, limit - 1), active];
}

export function isIdleDefaultBrowserUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === 'about:blank') return true;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, '');
    if (
      (host === 'gemini.google.com' || host === 'www.gemini.google.com') &&
      (path === '' || path === '/app' || /^\/u\/\d+(?:\/app)?$/.test(path))
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function selectIdleDefaultTabIds(
  tabs: ReadonlyArray<{ readonly id: string; readonly url: string; readonly control?: boolean }>,
  boundTabIds: ReadonlySet<string>,
): string[] {
  return tabs
    .filter((tab) => !boundTabIds.has(tab.id) && !tab.control && isIdleDefaultBrowserUrl(tab.url))
    .map((tab) => tab.id);
}

export function extractConcreteCloudSessionUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (host === 'gemini.google.com' || host === 'www.gemini.google.com') {
      const prefix = parts[0] === 'u' && parts[1] && /^\d+$/.test(parts[1]) ? `/u/${parts[1]}` : '';
      const rel = prefix ? parts.slice(2) : parts;
      if (rel[0] === 'app' && rel[1] && rel[1].length >= 4) {
        return `${parsed.origin}${prefix}/app/${rel[1]}`;
      }
      if (rel[0] === 'gem' && rel[1] && rel[2] && rel[2].length >= 4) {
        return `${parsed.origin}${prefix}/gem/${rel[1]}/${rel[2]}`;
      }
      return null;
    }
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? `${parsed.origin}${parsed.pathname}`
      : null;
  } catch {
    return null;
  }
}

export function extractCloudSessionShortId(rawUrl: string | undefined): string | null {
  const concrete = extractConcreteCloudSessionUrl(rawUrl);
  if (!concrete) return null;
  try {
    const parts = new URL(concrete).pathname.split('/').filter(Boolean);
    const id = parts[parts.length - 1];
    return id ? id.slice(0, 8) : null;
  } catch {
    return null;
  }
}

export type CloudSessionNavigationTarget =
  | { readonly kind: 'select-tab'; readonly tabId: string }
  | { readonly kind: 'open-tab'; readonly url: string }
  | { readonly kind: 'none' };

export function resolveCloudSessionNavigationTarget(params: {
  readonly tabId?: string;
  readonly sessionUrl?: string;
  readonly openTabs: ReadonlyArray<{ readonly id: string; readonly url: string }>;
}): CloudSessionNavigationTarget {
  const normalizedTarget = extractConcreteCloudSessionUrl(params.sessionUrl);
  const boundTab = params.tabId
    ? params.openTabs.find((tab) => tab.id === params.tabId)
    : undefined;

  if (normalizedTarget) {
    if (boundTab && extractConcreteCloudSessionUrl(boundTab.url) === normalizedTarget) {
      return { kind: 'select-tab', tabId: boundTab.id };
    }
    const matchedByUrl = params.openTabs.find(
      (tab) => extractConcreteCloudSessionUrl(tab.url) === normalizedTarget,
    );
    if (matchedByUrl) {
      return { kind: 'select-tab', tabId: matchedByUrl.id };
    }
    return { kind: 'open-tab', url: normalizedTarget };
  }

  if (boundTab) {
    return { kind: 'select-tab', tabId: boundTab.id };
  }
  if (params.sessionUrl?.trim()) {
    return { kind: 'open-tab', url: params.sessionUrl.trim() };
  }
  return { kind: 'none' };
}
