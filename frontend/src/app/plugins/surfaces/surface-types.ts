/**
 * @file 插件工作区 Surface 状态契约、键生成与同名标签消歧工具。
 * @implementation 定义 Surface 注册项与标签快照结构，并提供基于最小公共父路径段的 disambiguateSurfaceTabs 纯函数。
 * @updated 2026-12-26T06:48:00-08:00
 */
import type { PluginSurfaceHostGroup, PluginSurfaceRegistration } from '@shared/plugins';

export type PluginSurfaceScope = PluginSurfaceHostGroup | 'dock';

export interface RegisteredPluginSurface extends PluginSurfaceRegistration {
  readonly pluginId: string;
}

export interface PluginSurfaceTab {
  readonly key: string;
  readonly pluginId: string;
  readonly surfaceId: string;
  readonly resourceKey: string;
  readonly title: string;
  readonly icon?: string;
  readonly hostGroup?: PluginSurfaceHostGroup;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly refreshSeq: number;
}

export interface PluginSurfaceSnapshot {
  readonly tabs: readonly PluginSurfaceTab[];
  readonly activeTabKey: string | null;
}

export interface DisambiguatedSurfaceTab {
  readonly tab: PluginSurfaceTab;
  readonly displayLabel: string;
  readonly parentHint?: string;
}

export const EMPTY_SURFACE_SNAPSHOT: PluginSurfaceSnapshot = Object.freeze({
  tabs: Object.freeze([]),
  activeTabKey: null,
});

export const MAX_PLUGIN_SURFACE_TABS = 16;

export function surfaceDefinitionKey(pluginId: string, surfaceId: string): string {
  return `${pluginId}::${surfaceId}`;
}

export function scopeOfSurfaceTab(tab: PluginSurfaceTab): PluginSurfaceScope {
  return tab.hostGroup ?? 'dock';
}

export function buildSurfaceTabKey(
  pluginId: string,
  surfaceId: string,
  resourceKey: string,
): string {
  return `${pluginId}::${surfaceId}::${resourceKey}`;
}

function extractParentSegments(resourceKey: string): string[] {
  const normalizedPath = resourceKey.replace(/\\/g, '/');
  const segments = normalizedPath.split('/').filter(Boolean);
  return segments.length >= 2 ? segments.slice(0, -1) : [];
}

export function disambiguateSurfaceTabs(
  tabs: readonly PluginSurfaceTab[],
): readonly DisambiguatedSurfaceTab[] {
  const groups = new Map<string, PluginSurfaceTab[]>();
  for (const tab of tabs) {
    const bucket = groups.get(tab.title);
    if (bucket) bucket.push(tab);
    else groups.set(tab.title, [tab]);
  }

  const hintByKey = new Map<string, string>();
  for (const colliding of groups.values()) {
    if (colliding.length <= 1) continue;
    const parentLists = colliding.map((tab) => ({
      tab,
      parents: extractParentSegments(tab.resourceKey),
    }));
    const maxDepth = Math.max(1, ...parentLists.map((item) => item.parents.length));
    let resolvedDepth = 1;
    for (let depth = 1; depth <= maxDepth; depth++) {
      resolvedDepth = depth;
      const seen = new Set<string>();
      let allUnique = true;
      for (const item of parentLists) {
        const hint =
          item.parents.length > 0
            ? item.parents.slice(Math.max(0, item.parents.length - depth)).join('/')
            : item.tab.pluginId;
        if (seen.has(hint)) {
          allUnique = false;
          break;
        }
        seen.add(hint);
      }
      if (allUnique) break;
    }
    for (const item of parentLists) {
      const hint =
        item.parents.length > 0
          ? item.parents.slice(Math.max(0, item.parents.length - resolvedDepth)).join('/')
          : item.tab.pluginId;
      hintByKey.set(item.tab.key, hint);
    }
  }

  return tabs.map((tab) => {
    const parentHint = hintByKey.get(tab.key);
    return parentHint !== undefined
      ? { tab, displayLabel: tab.title, parentHint }
      : { tab, displayLabel: tab.title };
  });
}

export function notifySurfaceListeners<T extends unknown[]>(
  listeners: ReadonlySet<(...args: T) => void>,
  ...args: T
): void {
  for (const listener of [...listeners]) {
    try {
      listener(...args);
    } catch {
      /* Isolate subscriber errors. */
    }
  }
}

export function buildScopedSurfaceSnapshot(
  tabs: readonly PluginSurfaceTab[],
  scopedActive: string | undefined,
): PluginSurfaceSnapshot {
  if (tabs.length === 0) return EMPTY_SURFACE_SNAPSHOT;
  const active =
    scopedActive && tabs.some((tab) => tab.key === scopedActive)
      ? scopedActive
      : (tabs[0]?.key ?? null);
  return Object.freeze({ tabs: Object.freeze(tabs), activeTabKey: active });
}
