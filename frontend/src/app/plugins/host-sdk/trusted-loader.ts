/**
 * @file 负责按需加载、激活、停用 Tier 2 受信宿主扩展 ESM 模块，并在总开关关闭、卸载、显式停用或升级后触发受控渲染层软刷新净空。
 * @implementation 委托 sdk-factory、sync-planner 与 lifecycle-runner 完成冻结版 SDK 构造、同步规划与加载/卸载清理；通过 syncEpoch 拦截跨 await 过期调度。
 * @updated 2026-12-26T07:15:00-08:00
 */
import {
  ATELIER_HOST_VERSION,
  matchesPluginActivationEvent,
  shouldActivatePluginEagerly,
  type InstalledExternalPlugin,
  type PluginClientDiagnostics,
} from '@shared/plugins';
import { hostToastStore, type HostToastStore } from '@components/ui/toast-store';
import { pluginSurfaceRegistry, type PluginSurfaceRegistry } from '../surfaces/surface-store';
import { crossPluginBus, type CrossPluginBus } from './cross-plugin-bus';
import { hostFileViewerRegistry, type FileViewerRegistry } from './file-viewer-registry';
import { buildTrustedAssetUrl, DEFAULT_DEACTIVATE_TIMEOUT_MS } from './loader-helpers';
import { trustedPluginRegistry, type TrustedPluginContributionRegistry } from './slot-registry';
import {
  runTrustedPluginLoad,
  runTrustedPluginUnload,
  type PluginResourceRegistries,
} from './trusted-loader/lifecycle-runner';
import {
  buildPluginClientDiagnostics,
  canLoadDesiredPluginNow,
  classifySyncTargets,
  collectDiagnosticsPluginIds,
  hasDeferredPluginForEvent,
  pruneStaleLoaderState,
  reconcileDeferredCommandStubs,
  shouldTriggerRealmEviction,
  snapshotPrevEnabledFlags,
} from './trusted-loader/sync-planner';
import {
  createTrustedLoaderState,
  defaultImporter,
  defaultNowMs,
  defaultReload,
  resetTrustedLoaderState,
  type IncompatiblePluginInfo,
  type TrustedHostPluginLoaderOptions,
  type TrustedModuleImporter,
  type TrustedPluginSyncInput,
  type TrustedPluginSyncTarget,
} from './trusted-loader/types';
import { pluginStreamingWsClient, type PluginStreamingWsClient } from './ws-client';

export { buildTrustedAssetUrl };
export type { TrustedModuleImporter, TrustedPluginSyncInput, TrustedPluginSyncTarget };

export class TrustedHostPluginLoader {
  private readonly regs: PluginResourceRegistries;
  private readonly importModule: TrustedModuleImporter;
  private readonly onRequestReload: () => void;
  private readonly deactivateTimeoutMs: number;
  private readonly hostVersion: string;
  private readonly nowMs: () => number;
  private readonly state = createTrustedLoaderState();
  private readonly stateListeners = new Set<() => void>();
  private stateVersion = 0;

  constructor(options?: TrustedHostPluginLoaderOptions) {
    this.regs = {
      registry: (options?.registry ?? trustedPluginRegistry) as TrustedPluginContributionRegistry,
      surfaceRegistry: (options?.surfaceRegistry ?? pluginSurfaceRegistry) as PluginSurfaceRegistry,
      fileViewerRegistry: (options?.fileViewerRegistry ??
        hostFileViewerRegistry) as FileViewerRegistry,
      toastStore: (options?.toastStore ?? hostToastStore) as HostToastStore,
      wsClient: (options?.wsClient ?? pluginStreamingWsClient) as PluginStreamingWsClient,
      crossBus: (options?.crossBus ?? crossPluginBus) as CrossPluginBus,
    };
    this.importModule = options?.importModule ?? defaultImporter;
    this.onRequestReload = options?.onRequestReload ?? defaultReload;
    this.deactivateTimeoutMs = options?.deactivateTimeoutMs ?? DEFAULT_DEACTIVATE_TIMEOUT_MS;
    this.hostVersion = options?.hostVersion ?? ATELIER_HOST_VERSION;
    this.nowMs = options?.nowMs ?? defaultNowMs;
  }

  getActivePluginIds = (): string[] => [...this.state.active.keys()];
  hasPendingReload = (): boolean => this.state.pendingReload;
  getFailedPluginDigest = (id: string): string | undefined => this.state.failedDigests.get(id);
  getStateVersion = (): number => this.stateVersion;
  hasSynced = (): boolean => this.state.syncedOnce;
  getIncompatiblePlugins = (): ReadonlyMap<string, IncompatiblePluginInfo> =>
    this.state.incompatibleById;
  setActiveProjectId = (projectId: string | null): void =>
    this.regs.registry.setActiveProjectId(projectId);

  subscribeState = (listener: () => void): (() => void) => {
    this.stateListeners.add(listener);
    return () => void this.stateListeners.delete(listener);
  };

  private notifyStateChange(): void {
    this.stateVersion += 1;
    for (const listener of [...this.stateListeners]) {
      try {
        listener();
      } catch {
        /* Isolate subscriber errors. */
      }
    }
  }

  getPluginDiagnostics(pluginId: string): PluginClientDiagnostics {
    const s = this.state;
    return buildPluginClientDiagnostics({
      pluginId,
      isActive: s.active.has(pluginId),
      isInflight: s.inflight.has(pluginId),
      isDeferred: this.isPluginDeferred(pluginId),
      syncedOnce: s.syncedOnce,
      metrics: s.clientMetrics.get(pluginId),
      incompatible: s.incompatibleById.get(pluginId),
      desired: s.latestDesiredById.get(pluginId),
      failedDigest: s.failedDigests.get(pluginId),
      inactiveReason: s.inactiveReasonById.get(pluginId),
    });
  }

  getDiagnosticsSnapshot(): PluginClientDiagnostics[] {
    return collectDiagnosticsPluginIds(this.state).map((id) => this.getPluginDiagnostics(id));
  }

  hasDeferredForEvent(event: string): boolean {
    return hasDeferredPluginForEvent(this.state, event);
  }

  isPluginDeferred(pluginId: string): boolean {
    const s = this.state;
    const desired = s.latestDesiredById.get(pluginId);
    if (!desired || s.active.has(pluginId) || s.inflight.has(pluginId)) return false;
    return !shouldActivatePluginEagerly(desired.manifest.activationEvents);
  }

  async ensureActivated(pluginId: string): Promise<boolean> {
    const s = this.state;
    if (!s.latestAllowTrustedHostPlugins || s.pendingReload || s.reloadTriggered) return false;
    const desired = s.latestDesiredById.get(pluginId);
    if (!desired) return false;
    if (s.active.has(pluginId)) return true;
    if (s.failedDigests.get(pluginId) === desired.packageDigest) return false;
    s.demandedPluginIds.add(pluginId);
    const existing = s.inflight.get(pluginId);
    if (existing) {
      await existing;
      return s.active.has(pluginId);
    }
    await this.scheduleLoad(desired);
    return s.active.has(pluginId);
  }

  async activateByEvent(event: string, pluginId?: string): Promise<boolean> {
    const s = this.state;
    if (!pluginId) s.triggeredEvents.add(event);
    if (!s.latestAllowTrustedHostPlugins || s.pendingReload || s.reloadTriggered) return false;
    if (pluginId) {
      const desired = s.latestDesiredById.get(pluginId);
      if (!desired) return false;
      if (!matchesPluginActivationEvent(desired.manifest.activationEvents, event)) {
        return s.active.has(pluginId);
      }
      return this.ensureActivated(pluginId);
    }
    const tasks = [...s.latestDesiredById.values()]
      .filter(
        (d) =>
          !s.active.has(d.id) && matchesPluginActivationEvent(d.manifest.activationEvents, event),
      )
      .map((d) => this.ensureActivated(d.id));
    return tasks.length > 0 && (await Promise.all(tasks)).some(Boolean);
  }

  async sync(input: TrustedPluginSyncInput): Promise<void> {
    const s = this.state;
    const epoch = ++s.syncEpoch;
    const projectChanged =
      s.prevActiveProjectId !== undefined && s.prevActiveProjectId !== input.activeProjectId;
    s.prevActiveProjectId = input.activeProjectId;
    this.regs.registry.setActiveProjectId(input.activeProjectId);

    const { targetById, desiredById, incompatibleById, inactiveReasonById } = classifySyncTargets(
      input,
      this.hostVersion,
    );
    s.incompatibleById = incompatibleById;
    s.inactiveReasonById = inactiveReasonById;
    pruneStaleLoaderState({
      desiredById,
      targetById,
      demandedPluginIds: s.demandedPluginIds,
      failedDigests: s.failedDigests,
      clientMetrics: s.clientMetrics,
    });

    s.latestAllowTrustedHostPlugins = input.allowTrustedHostPlugins;
    s.latestIsStreamingRun = input.isStreamingRun;
    s.latestDesiredById = desiredById;
    s.syncedOnce = true;

    if (
      shouldTriggerRealmEviction({
        loadedRealmDigests: s.loadedRealmDigests,
        allowTrustedHostPlugins: s.latestAllowTrustedHostPlugins,
        targetById,
        prevEnabledById: s.prevEnabledById,
        prevEnabledInAnyScopeById: s.prevEnabledInAnyScopeById,
        projectChanged,
      })
    ) {
      s.pendingReload = true;
    }
    snapshotPrevEnabledFlags(input.targets, s.prevEnabledById, s.prevEnabledInAnyScopeById);

    const unloadTasks = [...s.active.entries()]
      .filter(([id, entry]) => desiredById.get(id)?.packageDigest !== entry.digest)
      .map(([id]) => this.unloadPlugin(id));
    if (unloadTasks.length > 0) await Promise.all(unloadTasks);

    if (s.pendingReload) {
      this.notifyStateChange();
      if (!s.latestIsStreamingRun) this.triggerReloadOnce();
      return;
    }
    if (epoch !== s.syncEpoch || !s.latestAllowTrustedHostPlugins || s.reloadTriggered) {
      this.notifyStateChange();
      return;
    }

    reconcileDeferredCommandStubs({
      latestDesiredById: s.latestDesiredById,
      activePluginIds: new Set(s.active.keys()),
      deferredCommandDisposers: s.deferredCommandDisposers,
      registry: this.regs.registry,
      clearStubs: (id) => this.clearDeferredCommandStubs(id),
      activateByEvent: (event, id) => this.activateByEvent(event, id),
    });
    this.notifyStateChange();

    const loads = [...s.latestDesiredById.values()]
      .filter((plugin) => canLoadDesiredPluginNow(plugin, s))
      .map((plugin) => this.scheduleLoad(plugin));
    if (loads.length > 0) await Promise.allSettled(loads);
  }

  async disposeAll(): Promise<void> {
    resetTrustedLoaderState(this.state);
    await Promise.all([...this.state.active.keys()].map((id) => this.unloadPlugin(id)));
    this.regs.crossBus.clearAll();
    this.notifyStateChange();
  }

  private clearDeferredCommandStubs(pluginId: string): void {
    const entry = this.state.deferredCommandDisposers.get(pluginId);
    if (!entry) return;
    this.state.deferredCommandDisposers.delete(pluginId);
    entry.dispose();
  }

  private scheduleLoad(plugin: InstalledExternalPlugin): Promise<void> {
    const s = this.state;
    const task = this.loadPlugin(plugin, this.regs.registry.getActiveProjectId()).finally(() => {
      if (s.inflight.get(plugin.id) === task) s.inflight.delete(plugin.id);
      const latest = s.latestDesiredById.get(plugin.id);
      if (latest && canLoadDesiredPluginNow(latest, s)) {
        const loadedDigest = s.loadedRealmDigests.get(plugin.id);
        if (loadedDigest && loadedDigest !== latest.packageDigest) {
          this.requestReloadOrDefer(s.latestIsStreamingRun);
          return;
        }
        void this.scheduleLoad(latest);
      }
    });
    s.inflight.set(plugin.id, task);
    return task;
  }

  private isStillDesired = (p: InstalledExternalPlugin): boolean =>
    this.state.latestAllowTrustedHostPlugins &&
    !this.state.pendingReload &&
    !this.state.reloadTriggered &&
    this.state.latestDesiredById.get(p.id)?.packageDigest === p.packageDigest;

  private requestReloadOrDefer(isStreamingRun: boolean): boolean {
    if (isStreamingRun) return ((this.state.pendingReload = true), false);
    this.triggerReloadOnce();
    return true;
  }

  private triggerReloadOnce(): void {
    this.state.pendingReload = false;
    if (!this.state.reloadTriggered) {
      this.state.reloadTriggered = true;
      this.onRequestReload();
    }
  }

  private loadPlugin(plugin: InstalledExternalPlugin, activeProjectId: string | null) {
    const s = this.state;
    return runTrustedPluginLoad({
      ...this.regs,
      plugin,
      activeProjectId,
      pendingUnload: s.unloading.get(plugin.id),
      importModule: this.importModule,
      deactivateTimeoutMs: this.deactivateTimeoutMs,
      nowMs: this.nowMs,
      loadedRealmDigests: s.loadedRealmDigests,
      failedDigests: s.failedDigests,
      clientMetrics: s.clientMetrics,
      active: s.active,
      isStillDesired: (p) => this.isStillDesired(p),
      shouldTriggerReloadOnAbort: () => s.pendingReload || !s.latestAllowTrustedHostPlugins,
      requestReloadOrDefer: () => void this.requestReloadOrDefer(s.latestIsStreamingRun),
      clearDeferredCommandStubs: (id) => this.clearDeferredCommandStubs(id),
      notifyStateChange: () => this.notifyStateChange(),
      sdkDeps: {
        ...this.regs,
        getLatestDesired: (id) => s.latestDesiredById.get(id),
        getLatestDesiredValues: () => s.latestDesiredById.values(),
        isPluginActive: (id) => s.active.has(id),
        getActivePluginIds: () => s.active.keys(),
        activateByEvent: (ev, id) => this.activateByEvent(ev, id),
      },
    });
  }

  private unloadPlugin(pluginId: string): Promise<void> {
    return runTrustedPluginUnload({
      regs: this.regs,
      pluginId,
      active: this.state.active,
      unloading: this.state.unloading,
      deactivateTimeoutMs: this.deactivateTimeoutMs,
      clearDeferredCommandStubs: (id) => this.clearDeferredCommandStubs(id),
      demandedPluginIds: this.state.demandedPluginIds,
      notifyStateChange: () => this.notifyStateChange(),
    });
  }
}

export const trustedPluginLoader = new TrustedHostPluginLoader();
