/**
 * @file 维护 Tier 2 插件的多标签工作区 Surface 定义与打开状态存储。
 * @implementation 按 { pluginId, surfaceId, resourceKey } 唯一键去重，重复打开同一资源自动聚焦并递增 refreshSeq；按 hostGroup / dock 独立维护激活标签与关闭/驱逐作用域，限制每组最大并发标签数防 DOM 无界膨胀，并在插件停用或卸载时确定性关闭全部关联标签页并通知宿主恢复焦点。
 * @updated 2026-12-20T19:58:00-08:00
 */
import type {
  OpenPluginSurfaceRequest,
  PluginSurfaceHostGroup,
  PluginSurfaceRegistration,
} from '@shared/plugins';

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

const EMPTY_SNAPSHOT: PluginSurfaceSnapshot = Object.freeze({
  tabs: Object.freeze([]),
  activeTabKey: null,
});

export const MAX_PLUGIN_SURFACE_TABS = 16;

function definitionKey(pluginId: string, surfaceId: string): string {
  return `${pluginId}::${surfaceId}`;
}

function scopeOfTab(tab: PluginSurfaceTab): PluginSurfaceScope {
  return tab.hostGroup ?? 'dock';
}

export function buildSurfaceTabKey(
  pluginId: string,
  surfaceId: string,
  resourceKey: string,
): string {
  return `${pluginId}::${surfaceId}::${resourceKey}`;
}

export class PluginSurfaceRegistry {
  private readonly definitions = new Map<string, RegisteredPluginSurface>();
  private readonly pendingOpens = new Map<string, OpenPluginSurfaceRequest>();
  private tabs: PluginSurfaceTab[] = [];
  private activeTabKey: string | null = null;
  private readonly activeTabKeyByScope = new Map<PluginSurfaceScope, string>();
  private snapshot: PluginSurfaceSnapshot = EMPTY_SNAPSHOT;
  private dockSnapshotCache: PluginSurfaceSnapshot | null = null;
  private readonly groupSnapshots = new Map<PluginSurfaceHostGroup, PluginSurfaceSnapshot>();
  private definitionVersion = 0;
  private readonly listeners = new Set<() => void>();
  private readonly definitionListeners = new Set<() => void>();
  private readonly allClosedListeners = new Set<() => void>();
  private readonly routeOpenListeners = new Set<
    (pluginId: string, request: OpenPluginSurfaceRequest) => void
  >();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  subscribeDefinitions = (listener: () => void): (() => void) => {
    this.definitionListeners.add(listener);
    return () => {
      this.definitionListeners.delete(listener);
    };
  };

  onAllTabsClosed = (listener: () => void): (() => void) => {
    this.allClosedListeners.add(listener);
    return () => {
      this.allClosedListeners.delete(listener);
    };
  };

  onOpenRouteSurface = (
    listener: (pluginId: string, request: OpenPluginSurfaceRequest) => void,
  ): (() => void) => {
    this.routeOpenListeners.add(listener);
    return () => {
      this.routeOpenListeners.delete(listener);
    };
  };

  getSnapshot = (): PluginSurfaceSnapshot => this.snapshot;

  getDefinitionVersion = (): number => this.definitionVersion;

  getTabCount = (): number => this.tabs.length;

  getDefinition(pluginId: string, surfaceId: string): RegisteredPluginSurface | undefined {
    return this.definitions.get(definitionKey(pluginId, surfaceId));
  }

  registerSurface(pluginId: string, registration: PluginSurfaceRegistration): () => void {
    const key = definitionKey(pluginId, registration.id);
    const entry: RegisteredPluginSurface = { ...registration, pluginId };
    this.definitions.set(key, entry);
    this.bumpDefinitions();
    const pending = this.pendingOpens.get(key);
    if (pending) {
      this.pendingOpens.delete(key);
      this.openSurface(pluginId, pending);
    }

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      if (this.definitions.get(key) === entry) {
        this.definitions.delete(key);
        this.bumpDefinitions();
        this.removeTabsMatching(
          (tab) => tab.pluginId === pluginId && tab.surfaceId === registration.id,
        );
      }
    };
  }

  requestRouteOpen(pluginId: string, request: OpenPluginSurfaceRequest): string {
    for (const listener of [...this.routeOpenListeners]) {
      try {
        listener(pluginId, request);
      } catch {
        /* Isolate route-navigation listener errors. */
      }
    }
    return buildSurfaceTabKey(pluginId, request.surfaceId, 'route');
  }

  /** Opens immediately if registered, otherwise queues until the plugin activates and registers the surface. */
  requestOpenSurface(pluginId: string, request: OpenPluginSurfaceRequest): string | null {
    const key = definitionKey(pluginId, request.surfaceId);
    if (this.definitions.has(key)) {
      this.pendingOpens.delete(key);
      return this.openSurface(pluginId, request);
    }
    this.pendingOpens.set(key, request);
    return null;
  }

  openSurface(pluginId: string, request: OpenPluginSurfaceRequest): string {
    const def = this.definitions.get(definitionKey(pluginId, request.surfaceId));
    if (!def) {
      throw new Error(`Surface "${request.surfaceId}" is not registered by plugin "${pluginId}".`);
    }

    const normalizedResourceKey = def.singleton
      ? 'singleton'
      : request.resourceKey?.trim() || 'default';
    const tabKey = buildSurfaceTabKey(pluginId, request.surfaceId, normalizedResourceKey);
    const existingIndex = this.tabs.findIndex((tab) => tab.key === tabKey);

    const existing = existingIndex >= 0 ? this.tabs[existingIndex] : undefined;
    if (existing) {
      const updated: PluginSurfaceTab = Object.freeze({
        ...existing,
        title: request.title?.trim() || existing.title,
        params:
          request.params !== undefined ? Object.freeze({ ...request.params }) : existing.params,
        refreshSeq: existing.refreshSeq + 1,
      });
      this.tabs = [
        ...this.tabs.slice(0, existingIndex),
        updated,
        ...this.tabs.slice(existingIndex + 1),
      ];
      this.activeTabKey = tabKey;
      this.activeTabKeyByScope.set(scopeOfTab(updated), tabKey);
      this.commit(false);
      return tabKey;
    }

    const created: PluginSurfaceTab = Object.freeze({
      key: tabKey,
      pluginId,
      surfaceId: request.surfaceId,
      resourceKey: normalizedResourceKey,
      title: request.title?.trim() || def.title,
      ...(def.icon ? { icon: def.icon } : {}),
      ...(def.hostGroup ? { hostGroup: def.hostGroup } : {}),
      ...(request.params !== undefined ? { params: Object.freeze({ ...request.params }) } : {}),
      refreshSeq: 1,
    });
    const scope = scopeOfTab(created);
    let baseTabs = this.tabs;
    const scopeTabs = baseTabs.filter((tab) => scopeOfTab(tab) === scope);
    if (scopeTabs.length >= MAX_PLUGIN_SURFACE_TABS) {
      const scopedActive = this.activeTabKeyByScope.get(scope);
      const evictCandidate = scopeTabs.find((tab) => tab.key !== scopedActive) ?? scopeTabs[0];
      if (evictCandidate) {
        const targetIndex = baseTabs.findIndex((tab) => tab.key === evictCandidate.key);
        if (targetIndex >= 0) {
          baseTabs = [...baseTabs.slice(0, targetIndex), ...baseTabs.slice(targetIndex + 1)];
        }
      }
    }
    this.tabs = [...baseTabs, created];
    this.activeTabKey = tabKey;
    this.activeTabKeyByScope.set(scope, tabKey);
    this.commit(false);
    return tabKey;
  }

  focusTab(tabKey: string): void {
    const target = this.tabs.find((tab) => tab.key === tabKey);
    if (!target) return;
    const scope = scopeOfTab(target);
    if (this.activeTabKey === tabKey && this.activeTabKeyByScope.get(scope) === tabKey) return;
    this.activeTabKey = tabKey;
    this.activeTabKeyByScope.set(scope, tabKey);
    this.commit(false);
  }

  closeTab(tabKey: string): void {
    this.removeTabsMatching((tab) => tab.key === tabKey);
  }

  closeSurface(pluginId: string, surfaceId: string, resourceKey?: string): void {
    if (resourceKey !== undefined) {
      const def = this.definitions.get(definitionKey(pluginId, surfaceId));
      const normalized = def?.singleton ? 'singleton' : resourceKey.trim() || 'default';
      const targetKey = buildSurfaceTabKey(pluginId, surfaceId, normalized);
      this.removeTabsMatching((tab) => tab.key === targetKey);
      return;
    }
    this.removeTabsMatching((tab) => tab.pluginId === pluginId && tab.surfaceId === surfaceId);
  }

  closeOtherTabs(keepTabKey: string, scope?: PluginSurfaceScope): void {
    this.removeTabsMatching(
      (tab) => tab.key !== keepTabKey && (scope === undefined || scopeOfTab(tab) === scope),
    );
  }

  closeAllTabs(scope?: PluginSurfaceScope): void {
    if (scope !== undefined) {
      this.removeTabsMatching((tab) => scopeOfTab(tab) === scope);
      return;
    }
    if (this.tabs.length === 0) return;
    this.tabs = [];
    this.activeTabKey = null;
    this.activeTabKeyByScope.clear();
    this.commit(true);
  }

  getHostGroupSnapshot = (hostGroup: PluginSurfaceHostGroup): PluginSurfaceSnapshot => {
    const cached = this.groupSnapshots.get(hostGroup);
    if (cached) return cached;
    const groupTabs = this.tabs.filter((tab) => tab.hostGroup === hostGroup);
    if (groupTabs.length === 0) {
      this.groupSnapshots.set(hostGroup, EMPTY_SNAPSHOT);
      return EMPTY_SNAPSHOT;
    }
    const scopedActive = this.activeTabKeyByScope.get(hostGroup);
    const active =
      scopedActive && groupTabs.some((tab) => tab.key === scopedActive)
        ? scopedActive
        : (groupTabs[0]?.key ?? null);
    const snap = Object.freeze({
      tabs: Object.freeze(groupTabs),
      activeTabKey: active,
    });
    this.groupSnapshots.set(hostGroup, snap);
    return snap;
  };

  getDockSnapshot = (): PluginSurfaceSnapshot => {
    if (this.dockSnapshotCache) return this.dockSnapshotCache;
    const dockTabs = this.tabs.filter((tab) => !tab.hostGroup);
    if (dockTabs.length === 0) {
      this.dockSnapshotCache = EMPTY_SNAPSHOT;
      return EMPTY_SNAPSHOT;
    }
    const scopedActive = this.activeTabKeyByScope.get('dock');
    const active =
      scopedActive && dockTabs.some((tab) => tab.key === scopedActive)
        ? scopedActive
        : (dockTabs[0]?.key ?? null);
    this.dockSnapshotCache = Object.freeze({
      tabs: Object.freeze(dockTabs),
      activeTabKey: active,
    });
    return this.dockSnapshotCache;
  };

  unregisterPlugin(pluginId: string): boolean {
    let removedDefinition = false;
    for (const [key, def] of [...this.definitions.entries()]) {
      if (def.pluginId === pluginId) {
        this.definitions.delete(key);
        removedDefinition = true;
      }
    }
    if (removedDefinition) {
      this.bumpDefinitions();
    }
    const prefix = `${pluginId}::`;
    for (const key of [...this.pendingOpens.keys()]) {
      if (key.startsWith(prefix)) {
        this.pendingOpens.delete(key);
      }
    }
    return this.removeTabsMatching((tab) => tab.pluginId === pluginId);
  }

  clearAll(): void {
    const hadTabs = this.tabs.length > 0;
    const hadDefinitions = this.definitions.size > 0;
    this.definitions.clear();
    this.pendingOpens.clear();
    if (hadDefinitions) {
      this.bumpDefinitions();
    }
    if (!hadTabs) return;
    this.tabs = [];
    this.activeTabKey = null;
    this.activeTabKeyByScope.clear();
    this.commit(true);
  }

  private removeTabsMatching(predicate: (tab: PluginSurfaceTab) => boolean): boolean {
    const hadTabs = this.tabs.length > 0;
    if (!hadTabs) return false;

    const activeIndex = this.tabs.findIndex((tab) => tab.key === this.activeTabKey);
    const prevScopeActiveIndices = new Map<PluginSurfaceScope, number>();
    for (const [scope, activeKey] of this.activeTabKeyByScope.entries()) {
      const scopeTabs = this.tabs.filter((tab) => scopeOfTab(tab) === scope);
      prevScopeActiveIndices.set(
        scope,
        scopeTabs.findIndex((tab) => tab.key === activeKey),
      );
    }

    const nextTabs = this.tabs.filter((tab) => !predicate(tab));
    if (nextTabs.length === this.tabs.length) return false;

    this.tabs = nextTabs;
    if (nextTabs.length === 0) {
      this.activeTabKey = null;
      this.activeTabKeyByScope.clear();
      this.commit(true);
      return true;
    }

    const remainingScopes = new Set<PluginSurfaceScope>(nextTabs.map(scopeOfTab));
    for (const scope of [...this.activeTabKeyByScope.keys()]) {
      if (!remainingScopes.has(scope)) {
        this.activeTabKeyByScope.delete(scope);
      }
    }
    for (const scope of remainingScopes) {
      const scopeTabs = nextTabs.filter((tab) => scopeOfTab(tab) === scope);
      const currentActive = this.activeTabKeyByScope.get(scope);
      if (!currentActive || !scopeTabs.some((tab) => tab.key === currentActive)) {
        const prevIndex = prevScopeActiveIndices.get(scope) ?? 0;
        const fallbackIndex = Math.min(Math.max(prevIndex, 0), scopeTabs.length - 1);
        const fallbackTab = scopeTabs[fallbackIndex] ?? scopeTabs[0];
        if (fallbackTab) {
          this.activeTabKeyByScope.set(scope, fallbackTab.key);
        }
      }
    }

    if (!nextTabs.some((tab) => tab.key === this.activeTabKey)) {
      const fallbackIndex = Math.min(Math.max(activeIndex, 0), nextTabs.length - 1);
      const fallbackTab = nextTabs[fallbackIndex] ?? nextTabs[0];
      this.activeTabKey = fallbackTab ? fallbackTab.key : null;
    }
    this.commit(false);
    return true;
  }

  private bumpDefinitions(): void {
    this.definitionVersion += 1;
    for (const listener of [...this.definitionListeners]) {
      try {
        listener();
      } catch {
        /* Isolate definition listener errors. */
      }
    }
  }

  private commit(becameEmpty: boolean): void {
    this.dockSnapshotCache = null;
    this.groupSnapshots.clear();
    this.snapshot =
      this.tabs.length === 0
        ? EMPTY_SNAPSHOT
        : Object.freeze({
            tabs: Object.freeze([...this.tabs]),
            activeTabKey: this.activeTabKey,
          });
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        /* Isolate subscriber errors. */
      }
    }
    if (becameEmpty) {
      for (const listener of [...this.allClosedListeners]) {
        try {
          listener();
        } catch {
          /* Isolate focus-restoration listener errors. */
        }
      }
    }
  }
}

export const pluginSurfaceRegistry = new PluginSurfaceRegistry();

export interface DisambiguatedSurfaceTab {
  readonly tab: PluginSurfaceTab;
  readonly displayLabel: string;
  readonly parentHint?: string;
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
