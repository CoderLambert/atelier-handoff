/**
 * @file 维护 Tier 2 插件的多标签工作区 Surface 定义与打开状态存储。
 * @implementation 按 { pluginId, surfaceId, resourceKey } 唯一键去重，按 hostGroup / dock 独立维护激活标签与驱逐上限，并在插件停用或卸载时确定性关闭关联标签页。
 * @updated 2026-12-26T07:05:00-08:00
 */
import type {
  OpenPluginSurfaceRequest,
  PluginSurfaceHostGroup,
  PluginSurfaceRegistration,
} from '@shared/plugins';
import {
  buildScopedSurfaceSnapshot,
  buildSurfaceTabKey,
  notifySurfaceListeners,
  disambiguateSurfaceTabs,
  EMPTY_SURFACE_SNAPSHOT,
  MAX_PLUGIN_SURFACE_TABS,
  scopeOfSurfaceTab,
  surfaceDefinitionKey,
  type DisambiguatedSurfaceTab,
  type PluginSurfaceScope,
  type PluginSurfaceSnapshot,
  type PluginSurfaceTab,
  type RegisteredPluginSurface,
} from './surface-types';

export { buildSurfaceTabKey, disambiguateSurfaceTabs, MAX_PLUGIN_SURFACE_TABS };
export type {
  DisambiguatedSurfaceTab,
  PluginSurfaceScope,
  PluginSurfaceSnapshot,
  PluginSurfaceTab,
  RegisteredPluginSurface,
};

export class PluginSurfaceRegistry {
  private readonly definitions = new Map<string, RegisteredPluginSurface>();
  private readonly pendingOpens = new Map<string, OpenPluginSurfaceRequest>();
  private tabs: PluginSurfaceTab[] = [];
  private activeTabKey: string | null = null;
  private readonly activeTabKeyByScope = new Map<PluginSurfaceScope, string>();
  private snapshot: PluginSurfaceSnapshot = EMPTY_SURFACE_SNAPSHOT;
  private dockSnapshotCache: PluginSurfaceSnapshot | null = null;
  private readonly groupSnapshots = new Map<PluginSurfaceHostGroup, PluginSurfaceSnapshot>();
  private definitionVersion = 0;
  private readonly listeners = new Set<() => void>();
  private readonly definitionListeners = new Set<() => void>();
  private readonly allClosedListeners = new Set<() => void>();
  private readonly routeOpenListeners = new Set<
    (pluginId: string, request: OpenPluginSurfaceRequest) => void
  >();

  private addListener<T>(set: Set<T>, listener: T): () => void {
    set.add(listener);
    return () => void set.delete(listener);
  }

  subscribe = (listener: () => void): (() => void) => this.addListener(this.listeners, listener);
  subscribeDefinitions = (listener: () => void): (() => void) =>
    this.addListener(this.definitionListeners, listener);
  onAllTabsClosed = (listener: () => void): (() => void) =>
    this.addListener(this.allClosedListeners, listener);
  onOpenRouteSurface = (
    listener: (pluginId: string, request: OpenPluginSurfaceRequest) => void,
  ): (() => void) => this.addListener(this.routeOpenListeners, listener);

  getSnapshot = (): PluginSurfaceSnapshot => this.snapshot;
  getDefinitionVersion = (): number => this.definitionVersion;
  getTabCount = (): number => this.tabs.length;

  getDefinition(pluginId: string, surfaceId: string): RegisteredPluginSurface | undefined {
    return this.definitions.get(surfaceDefinitionKey(pluginId, surfaceId));
  }

  registerSurface(pluginId: string, registration: PluginSurfaceRegistration): () => void {
    const key = surfaceDefinitionKey(pluginId, registration.id);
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
    notifySurfaceListeners(this.routeOpenListeners, pluginId, request);
    return buildSurfaceTabKey(pluginId, request.surfaceId, 'route');
  }

  /** Opens immediately if registered, otherwise queues until the plugin activates and registers the surface. */
  requestOpenSurface(pluginId: string, request: OpenPluginSurfaceRequest): string | null {
    const key = surfaceDefinitionKey(pluginId, request.surfaceId);
    if (this.definitions.has(key)) {
      this.pendingOpens.delete(key);
      return this.openSurface(pluginId, request);
    }
    this.pendingOpens.set(key, request);
    return null;
  }

  openSurface(pluginId: string, request: OpenPluginSurfaceRequest): string {
    const def = this.definitions.get(surfaceDefinitionKey(pluginId, request.surfaceId));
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
      this.activeTabKeyByScope.set(scopeOfSurfaceTab(updated), tabKey);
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
    const scope = scopeOfSurfaceTab(created);
    let baseTabs = this.tabs;
    const scopeTabs = baseTabs.filter((tab) => scopeOfSurfaceTab(tab) === scope);
    if (scopeTabs.length >= MAX_PLUGIN_SURFACE_TABS) {
      const scopedActive = this.activeTabKeyByScope.get(scope);
      const evictCandidate = scopeTabs.find((tab) => tab.key !== scopedActive) ?? scopeTabs[0];
      const targetIndex = evictCandidate
        ? baseTabs.findIndex((tab) => tab.key === evictCandidate.key)
        : -1;
      if (targetIndex >= 0) {
        baseTabs = [...baseTabs.slice(0, targetIndex), ...baseTabs.slice(targetIndex + 1)];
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
    const scope = scopeOfSurfaceTab(target);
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
      const def = this.definitions.get(surfaceDefinitionKey(pluginId, surfaceId));
      const normalized = def?.singleton ? 'singleton' : resourceKey.trim() || 'default';
      const targetKey = buildSurfaceTabKey(pluginId, surfaceId, normalized);
      this.removeTabsMatching((tab) => tab.key === targetKey);
      return;
    }
    this.removeTabsMatching((tab) => tab.pluginId === pluginId && tab.surfaceId === surfaceId);
  }

  closeOtherTabs(keepTabKey: string, scope?: PluginSurfaceScope): void {
    this.removeTabsMatching(
      (tab) => tab.key !== keepTabKey && (scope === undefined || scopeOfSurfaceTab(tab) === scope),
    );
  }

  closeAllTabs(scope?: PluginSurfaceScope): void {
    if (scope !== undefined) {
      this.removeTabsMatching((tab) => scopeOfSurfaceTab(tab) === scope);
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
    const snap = buildScopedSurfaceSnapshot(
      this.tabs.filter((tab) => tab.hostGroup === hostGroup),
      this.activeTabKeyByScope.get(hostGroup),
    );
    this.groupSnapshots.set(hostGroup, snap);
    return snap;
  };

  getDockSnapshot = (): PluginSurfaceSnapshot => {
    if (this.dockSnapshotCache) return this.dockSnapshotCache;
    this.dockSnapshotCache = buildScopedSurfaceSnapshot(
      this.tabs.filter((tab) => !tab.hostGroup),
      this.activeTabKeyByScope.get('dock'),
    );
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
    if (removedDefinition) this.bumpDefinitions();
    const prefix = `${pluginId}::`;
    for (const key of [...this.pendingOpens.keys()]) {
      if (key.startsWith(prefix)) this.pendingOpens.delete(key);
    }
    return this.removeTabsMatching((tab) => tab.pluginId === pluginId);
  }

  clearAll(): void {
    const hadTabs = this.tabs.length > 0;
    const hadDefinitions = this.definitions.size > 0;
    this.definitions.clear();
    this.pendingOpens.clear();
    if (hadDefinitions) this.bumpDefinitions();
    if (!hadTabs) return;
    this.tabs = [];
    this.activeTabKey = null;
    this.activeTabKeyByScope.clear();
    this.commit(true);
  }

  private removeTabsMatching(predicate: (tab: PluginSurfaceTab) => boolean): boolean {
    if (this.tabs.length === 0) return false;
    const activeIndex = this.tabs.findIndex((tab) => tab.key === this.activeTabKey);
    const prevScopeActiveIndices = new Map<PluginSurfaceScope, number>();
    for (const [scope, activeKey] of this.activeTabKeyByScope.entries()) {
      const scopeTabs = this.tabs.filter((tab) => scopeOfSurfaceTab(tab) === scope);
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

    const remainingScopes = new Set<PluginSurfaceScope>(nextTabs.map(scopeOfSurfaceTab));
    for (const scope of [...this.activeTabKeyByScope.keys()]) {
      if (!remainingScopes.has(scope)) this.activeTabKeyByScope.delete(scope);
    }
    for (const scope of remainingScopes) {
      const scopeTabs = nextTabs.filter((tab) => scopeOfSurfaceTab(tab) === scope);
      const currentActive = this.activeTabKeyByScope.get(scope);
      if (!currentActive || !scopeTabs.some((tab) => tab.key === currentActive)) {
        const fallbackIndex = Math.min(
          Math.max(prevScopeActiveIndices.get(scope) ?? 0, 0),
          scopeTabs.length - 1,
        );
        const fallbackTab = scopeTabs[fallbackIndex] ?? scopeTabs[0];
        if (fallbackTab) this.activeTabKeyByScope.set(scope, fallbackTab.key);
      }
    }
    if (!nextTabs.some((tab) => tab.key === this.activeTabKey)) {
      const fallbackIndex = Math.min(Math.max(activeIndex, 0), nextTabs.length - 1);
      this.activeTabKey = (nextTabs[fallbackIndex] ?? nextTabs[0])?.key ?? null;
    }
    this.commit(false);
    return true;
  }

  private bumpDefinitions(): void {
    this.definitionVersion += 1;
    notifySurfaceListeners(this.definitionListeners);
  }

  private commit(becameEmpty: boolean): void {
    this.dockSnapshotCache = null;
    this.groupSnapshots.clear();
    this.snapshot =
      this.tabs.length === 0
        ? EMPTY_SURFACE_SNAPSHOT
        : Object.freeze({ tabs: Object.freeze([...this.tabs]), activeTabKey: this.activeTabKey });
    notifySurfaceListeners(this.listeners);
    if (becameEmpty) notifySurfaceListeners(this.allClosedListeners);
  }
}

export const pluginSurfaceRegistry = new PluginSurfaceRegistry();
