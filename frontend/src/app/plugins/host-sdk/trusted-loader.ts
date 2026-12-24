/**
 * @file 负责按需加载、激活、停用 Tier 2 受信宿主扩展 ESM 模块，并在总开关关闭、卸载、显式停用或升级后触发受控渲染层软刷新净空。
 * @implementation 构造带 disposed 短路保护的冻结版 AtelierHostSDK；对 deactivate() 施加有界超时与单飞卸载等待防挂死或重入竞态；通过 syncEpoch 拦截跨 await 过期调度，并对激活抛错保留诊断 error 通知。
 * @updated 2026-12-23T04:05:00-08:00
 */
import {
  ATELIER_HOST_SDK_VERSION,
  ATELIER_HOST_VERSION,
  checkAtelierEngineCompatibility,
  matchesPluginActivationEvent,
  shouldActivatePluginEagerly,
  type AtelierHostSDK,
  type AtelierTrustedPluginModule,
  type InstalledExternalPlugin,
  type PluginClientDiagnostics,
  type PluginClientInactiveReason,
  type PluginClientLifecycleState,
} from '@shared/plugins';
import { callExternalPluginWorker } from '@/use-query/plugins/use-call-plugin-worker';
import { deletePluginStorageItem } from '@/use-query/plugins/use-delete-plugin-storage';
import { fetchPluginStorageItems } from '@/use-query/plugins/use-plugin-storage';
import { fetchPluginStorageItem } from '@/use-query/plugins/use-plugin-storage-item';
import { putPluginStorageItem } from '@/use-query/plugins/use-put-plugin-storage';
import { HOST_UI_COMPONENTS } from './ui-primitives';
import { hostFileViewerRegistry, type FileViewerRegistry } from './file-viewer-registry';
import {
  crossPluginBus,
  PluginCommandUnavailableError,
  type CrossPluginBus,
} from './cross-plugin-bus';
import { createWorkbenchDiagnosticsBridge } from './diagnostics-bridge';
import {
  getRuntimeShortcutPreferences,
  setRuntimeShortcutPreferences,
  subscribeRuntimeShortcutPreferences,
} from '@features/shortcuts/shortcut-preferences-runtime';
import { api as hostApiRequest } from '@/api/client';
import { shortcutPreferencesSchema } from '@shared/shortcuts';
import { createWorkbenchEditorExtensionsBridge } from './editor-extensions-bridge';
import {
  removePluginContributedExtensions,
  setPluginContributedExtensions,
} from '@/app/editor-extensions/contributed-store';
import { workbenchPluginBridge } from './workbench-bridge';
import { hostToastStore, type HostToastStore } from '@components/ui/toast-store';
import { PluginDisposableStore } from '../lifecycle';
import { pluginSurfaceRegistry, type PluginSurfaceRegistry } from '../surfaces/surface-store';
import {
  buildSlotItemKey,
  workbenchNavigationStore,
} from '../workbench/workbench-navigation-store';
import {
  bindDisposable,
  buildTrustedAssetUrl,
  DEFAULT_DEACTIVATE_TIMEOUT_MS,
  isApprovedTrustedHost,
  runBoundedDeactivate,
} from './loader-helpers';
import { trustedPluginRegistry, type TrustedPluginContributionRegistry } from './slot-registry';
import { pluginStreamingWsClient, type PluginStreamingWsClient } from './ws-client';

export { buildTrustedAssetUrl };

export interface TrustedPluginSyncTarget {
  readonly plugin: InstalledExternalPlugin;
  readonly enabled: boolean;
  readonly enabledInAnyScope?: boolean;
}

export interface TrustedPluginSyncInput {
  readonly allowTrustedHostPlugins: boolean;
  readonly targets: readonly TrustedPluginSyncTarget[];
  readonly activeProjectId: string | null;
  readonly isStreamingRun: boolean;
}

interface ActiveTrustedPluginEntry {
  readonly pluginId: string;
  readonly digest: string;
  readonly module: AtelierTrustedPluginModule;
  readonly disposables: PluginDisposableStore;
}

export type TrustedModuleImporter = (url: string) => Promise<AtelierTrustedPluginModule>;

const defaultImporter: TrustedModuleImporter = async (url) => {
  const loaded: unknown = await import(/* @vite-ignore */ url);
  return loaded as AtelierTrustedPluginModule;
};

const defaultReload = () => {
  if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
    window.location.reload();
  }
};

const NOOP_DISPOSE = () => {};
const MAX_CLIENT_DIAGNOSTIC_ERROR_LENGTH = 200;

const defaultNowMs = () =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

function formatDiagnosticError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const normalized = raw.replace(/\s+/g, ' ').trim() || 'Unknown activation error';
  if (normalized.length <= MAX_CLIENT_DIAGNOSTIC_ERROR_LENGTH) return normalized;
  return `${normalized.slice(0, MAX_CLIENT_DIAGNOSTIC_ERROR_LENGTH - 1)}…`;
}

interface ClientPluginMetrics {
  digest: string;
  coldActivationMs: number | null;
  activationCount: number;
  lastError: string | null;
}

export class TrustedHostPluginLoader {
  private readonly registry: TrustedPluginContributionRegistry;
  private readonly surfaceRegistry: PluginSurfaceRegistry;
  private readonly fileViewerRegistry: FileViewerRegistry;
  private readonly toastStore: HostToastStore;
  private readonly wsClient: PluginStreamingWsClient;
  private readonly crossBus: CrossPluginBus;
  private readonly importModule: TrustedModuleImporter;
  private readonly onRequestReload: () => void;
  private readonly deactivateTimeoutMs: number;
  private readonly hostVersion: string;
  private readonly nowMs: () => number;
  private readonly active = new Map<string, ActiveTrustedPluginEntry>();
  private readonly clientMetrics = new Map<string, ClientPluginMetrics>();
  private readonly inflight = new Map<string, Promise<void>>();
  private readonly unloading = new Map<string, Promise<void>>();
  private readonly loadedRealmDigests = new Map<string, string>();
  private readonly failedDigests = new Map<string, string>();
  private readonly inactiveReasonById = new Map<string, PluginClientInactiveReason>();
  private readonly incompatibleById = new Map<
    string,
    { readonly requiredRange: string; readonly hostVersion: string; readonly reason: string }
  >();
  private readonly demandedPluginIds = new Set<string>();
  private readonly triggeredEvents = new Set<string>();
  private readonly deferredCommandDisposers = new Map<
    string,
    { readonly digest: string; readonly dispose: () => void }
  >();
  private readonly stateListeners = new Set<() => void>();
  private stateVersion = 0;
  private syncedOnce = false;
  private readonly prevEnabledById = new Map<string, boolean>();
  private readonly prevEnabledInAnyScopeById = new Map<string, boolean>();
  private prevActiveProjectId: string | null | undefined = undefined;
  private latestDesiredById = new Map<string, InstalledExternalPlugin>();
  private latestAllowTrustedHostPlugins = false;
  private latestIsStreamingRun = false;
  private syncEpoch = 0;
  private pendingReload = false;
  private reloadTriggered = false;

  constructor(options?: {
    registry?: TrustedPluginContributionRegistry;
    surfaceRegistry?: PluginSurfaceRegistry;
    fileViewerRegistry?: FileViewerRegistry;
    toastStore?: HostToastStore;
    wsClient?: PluginStreamingWsClient;
    crossBus?: CrossPluginBus;
    importModule?: TrustedModuleImporter;
    onRequestReload?: () => void;
    deactivateTimeoutMs?: number;
    hostVersion?: string;
    nowMs?: () => number;
  }) {
    this.registry = options?.registry ?? trustedPluginRegistry;
    this.surfaceRegistry = options?.surfaceRegistry ?? pluginSurfaceRegistry;
    this.fileViewerRegistry = options?.fileViewerRegistry ?? hostFileViewerRegistry;
    this.toastStore = options?.toastStore ?? hostToastStore;
    this.wsClient = options?.wsClient ?? pluginStreamingWsClient;
    this.crossBus = options?.crossBus ?? crossPluginBus;
    this.importModule = options?.importModule ?? defaultImporter;
    this.onRequestReload = options?.onRequestReload ?? defaultReload;
    this.deactivateTimeoutMs = options?.deactivateTimeoutMs ?? DEFAULT_DEACTIVATE_TIMEOUT_MS;
    this.hostVersion = options?.hostVersion ?? ATELIER_HOST_VERSION;
    this.nowMs = options?.nowMs ?? defaultNowMs;
  }

  getActivePluginIds(): string[] {
    return [...this.active.keys()];
  }

  hasPendingReload(): boolean {
    return this.pendingReload;
  }

  getFailedPluginDigest(pluginId: string): string | undefined {
    return this.failedDigests.get(pluginId);
  }

  subscribeState = (listener: () => void): (() => void) => {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  };

  getStateVersion = (): number => this.stateVersion;

  hasSynced(): boolean {
    return this.syncedOnce;
  }

  private notifyStateChange(): void {
    this.stateVersion += 1;
    for (const listener of [...this.stateListeners]) {
      try {
        listener();
      } catch {
        // Ignore subscriber errors so loader state updates stay consistent.
      }
    }
  }

  getIncompatiblePlugins(): ReadonlyMap<
    string,
    { readonly requiredRange: string; readonly hostVersion: string; readonly reason: string }
  > {
    return this.incompatibleById;
  }

  getPluginDiagnostics(pluginId: string): PluginClientDiagnostics {
    const metrics = this.clientMetrics.get(pluginId);
    const incompatible = this.incompatibleById.get(pluginId);
    const desired = this.latestDesiredById.get(pluginId);
    let state: PluginClientLifecycleState;
    if (this.active.has(pluginId)) {
      state = 'active';
    } else if (incompatible) {
      state = 'incompatible';
    } else if (desired && this.failedDigests.get(pluginId) === desired.packageDigest) {
      state = 'failed';
    } else if (this.isPluginDeferred(pluginId)) {
      state = 'deferred';
    } else {
      state = 'inactive';
    }
    const inactiveReason: PluginClientInactiveReason | null =
      state === 'inactive'
        ? this.inflight.has(pluginId)
          ? 'loading'
          : !this.syncedOnce
            ? 'not-synced'
            : (this.inactiveReasonById.get(pluginId) ?? null)
        : null;
    return {
      pluginId,
      state,
      coldActivationMs: metrics?.coldActivationMs ?? null,
      activationCount: metrics?.activationCount ?? 0,
      lastError: metrics?.lastError ?? null,
      incompatibleReason: incompatible?.reason ?? null,
      inactiveReason,
    };
  }

  getDiagnosticsSnapshot(): PluginClientDiagnostics[] {
    const pluginIds = new Set<string>([
      ...this.active.keys(),
      ...this.latestDesiredById.keys(),
      ...this.incompatibleById.keys(),
      ...this.failedDigests.keys(),
      ...this.clientMetrics.keys(),
    ]);
    return [...pluginIds].sort().map((id) => this.getPluginDiagnostics(id));
  }

  hasDeferredForEvent(event: string): boolean {
    if (!this.latestAllowTrustedHostPlugins || this.pendingReload || this.reloadTriggered) {
      return false;
    }
    for (const desired of this.latestDesiredById.values()) {
      if (this.active.has(desired.id) || this.inflight.has(desired.id)) continue;
      if (this.failedDigests.get(desired.id) === desired.packageDigest) continue;
      if (shouldActivatePluginEagerly(desired.manifest.activationEvents)) continue;
      if (matchesPluginActivationEvent(desired.manifest.activationEvents, event)) {
        return true;
      }
    }
    return false;
  }

  isPluginDeferred(pluginId: string): boolean {
    const desired = this.latestDesiredById.get(pluginId);
    if (!desired) return false;
    if (this.active.has(pluginId) || this.inflight.has(pluginId)) return false;
    return !shouldActivatePluginEagerly(desired.manifest.activationEvents);
  }

  async ensureActivated(pluginId: string): Promise<boolean> {
    if (!this.latestAllowTrustedHostPlugins || this.pendingReload || this.reloadTriggered) {
      return false;
    }
    const desired = this.latestDesiredById.get(pluginId);
    if (!desired) return false;
    if (this.active.has(pluginId)) return true;
    if (this.failedDigests.get(pluginId) === desired.packageDigest) return false;
    this.demandedPluginIds.add(pluginId);
    const existingInflight = this.inflight.get(pluginId);
    if (existingInflight) {
      await existingInflight;
      return this.active.has(pluginId);
    }
    await this.scheduleLoad(desired);
    return this.active.has(pluginId);
  }

  async activateByEvent(event: string, pluginId?: string): Promise<boolean> {
    if (!pluginId) {
      this.triggeredEvents.add(event);
    }
    if (!this.latestAllowTrustedHostPlugins || this.pendingReload || this.reloadTriggered) {
      return false;
    }
    if (pluginId) {
      const desired = this.latestDesiredById.get(pluginId);
      if (!desired) return false;
      if (!matchesPluginActivationEvent(desired.manifest.activationEvents, event)) {
        return this.active.has(pluginId);
      }
      return this.ensureActivated(pluginId);
    }
    const tasks: Promise<boolean>[] = [];
    for (const desired of this.latestDesiredById.values()) {
      if (this.active.has(desired.id)) continue;
      if (!matchesPluginActivationEvent(desired.manifest.activationEvents, event)) continue;
      tasks.push(this.ensureActivated(desired.id));
    }
    if (tasks.length === 0) return false;
    const results = await Promise.all(tasks);
    return results.some(Boolean);
  }

  setActiveProjectId(projectId: string | null): void {
    this.registry.setActiveProjectId(projectId);
  }

  async sync(input: TrustedPluginSyncInput): Promise<void> {
    const epoch = ++this.syncEpoch;
    const projectChanged =
      this.prevActiveProjectId !== undefined && this.prevActiveProjectId !== input.activeProjectId;
    this.prevActiveProjectId = input.activeProjectId;
    this.registry.setActiveProjectId(input.activeProjectId);

    const targetById = new Map<string, TrustedPluginSyncTarget>();
    const desiredById = new Map<string, InstalledExternalPlugin>();
    this.incompatibleById.clear();
    this.inactiveReasonById.clear();
    for (const target of input.targets) {
      targetById.set(target.plugin.id, target);
      if (!input.allowTrustedHostPlugins) {
        this.inactiveReasonById.set(target.plugin.id, 'policy-disabled');
        continue;
      }
      if (!target.plugin.manifest.uiBundle) {
        this.inactiveReasonById.set(target.plugin.id, 'missing-ui-bundle');
        continue;
      }
      if (!isApprovedTrustedHost(target.plugin)) {
        this.inactiveReasonById.set(target.plugin.id, 'unapproved-digest');
        continue;
      }
      if (!target.enabled) {
        this.inactiveReasonById.set(
          target.plugin.id,
          target.enabledInAnyScope ? 'disabled-in-project' : 'disabled',
        );
        continue;
      }
      if (input.allowTrustedHostPlugins && target.enabled && isApprovedTrustedHost(target.plugin)) {
        const engineCompat = checkAtelierEngineCompatibility(
          this.hostVersion,
          target.plugin.manifest.engines?.atelier,
        );
        if (!engineCompat.compatible && target.plugin.manifest.engines?.atelier) {
          this.incompatibleById.set(target.plugin.id, {
            requiredRange: target.plugin.manifest.engines.atelier,
            hostVersion: this.hostVersion,
            reason: engineCompat.reason ?? '插件与当前 Atelier 宿主版本不兼容。',
          });
          continue;
        }
        desiredById.set(target.plugin.id, target.plugin);
      }
    }
    for (const pluginId of [...this.demandedPluginIds]) {
      if (!desiredById.has(pluginId)) {
        this.demandedPluginIds.delete(pluginId);
      }
    }

    for (const [failedId, failedDigest] of [...this.failedDigests.entries()]) {
      const desired = desiredById.get(failedId);
      if (!desired || desired.packageDigest !== failedDigest) {
        this.failedDigests.delete(failedId);
      }
    }
    for (const [metricId, metrics] of [...this.clientMetrics.entries()]) {
      const target = targetById.get(metricId);
      if (!target || target.plugin.packageDigest !== metrics.digest) {
        this.clientMetrics.delete(metricId);
      }
    }

    this.latestAllowTrustedHostPlugins = input.allowTrustedHostPlugins;
    this.latestIsStreamingRun = input.isStreamingRun;
    this.latestDesiredById = desiredById;
    this.syncedOnce = true;

    let needsRealmEvictionReload = false;
    if (this.loadedRealmDigests.size > 0) {
      if (!this.latestAllowTrustedHostPlugins) {
        needsRealmEvictionReload = true;
      } else {
        for (const [loadedId, loadedDigest] of this.loadedRealmDigests.entries()) {
          const currentTarget = targetById.get(loadedId);
          if (
            !currentTarget ||
            currentTarget.plugin.packageDigest !== loadedDigest ||
            !isApprovedTrustedHost(currentTarget.plugin)
          ) {
            needsRealmEvictionReload = true;
            break;
          }
          const wasEnabled = this.prevEnabledById.get(loadedId) ?? false;
          const explicitlyDisabledInCurrentView =
            !projectChanged && wasEnabled && !currentTarget.enabled;
          const disabledEverywhere =
            currentTarget.enabledInAnyScope !== undefined &&
            (this.prevEnabledInAnyScopeById.get(loadedId) ?? wasEnabled) &&
            !currentTarget.enabledInAnyScope;
          if (explicitlyDisabledInCurrentView || disabledEverywhere) {
            needsRealmEvictionReload = true;
            break;
          }
        }
      }
    }

    this.prevEnabledById.clear();
    this.prevEnabledInAnyScopeById.clear();
    for (const target of input.targets) {
      this.prevEnabledById.set(target.plugin.id, target.enabled);
      if (target.enabledInAnyScope !== undefined) {
        this.prevEnabledInAnyScopeById.set(target.plugin.id, target.enabledInAnyScope);
      }
    }

    if (needsRealmEvictionReload) {
      this.pendingReload = true;
    }

    const unloadTasks: Promise<void>[] = [];
    for (const [pluginId, entry] of [...this.active.entries()]) {
      const desired = desiredById.get(pluginId);
      if (!desired || desired.packageDigest !== entry.digest) {
        unloadTasks.push(this.unloadPlugin(pluginId));
      }
    }
    if (unloadTasks.length > 0) {
      await Promise.all(unloadTasks);
    }

    if (this.pendingReload) {
      this.notifyStateChange();
      if (!this.latestIsStreamingRun) {
        this.triggerReloadOnce();
      }
      return;
    }

    if (epoch !== this.syncEpoch || !this.latestAllowTrustedHostPlugins || this.reloadTriggered) {
      this.notifyStateChange();
      return;
    }

    this.syncDeferredCommandStubs();
    this.notifyStateChange();

    const loads: Promise<void>[] = [];
    for (const plugin of this.latestDesiredById.values()) {
      if (this.active.has(plugin.id) || this.inflight.has(plugin.id)) continue;
      if (this.failedDigests.get(plugin.id) === plugin.packageDigest) continue;
      const matchesTriggeredEvent = [...this.triggeredEvents].some((ev) =>
        matchesPluginActivationEvent(plugin.manifest.activationEvents, ev),
      );
      const shouldLoadNow =
        shouldActivatePluginEagerly(plugin.manifest.activationEvents) ||
        this.demandedPluginIds.has(plugin.id) ||
        matchesTriggeredEvent;
      if (!shouldLoadNow) continue;
      loads.push(this.scheduleLoad(plugin));
    }

    if (loads.length > 0) {
      await Promise.allSettled(loads);
    }
  }

  async disposeAll(): Promise<void> {
    this.syncEpoch += 1;
    this.latestAllowTrustedHostPlugins = false;
    this.syncedOnce = false;
    this.latestDesiredById = new Map();
    this.failedDigests.clear();
    this.incompatibleById.clear();
    this.inactiveReasonById.clear();
    this.demandedPluginIds.clear();
    this.triggeredEvents.clear();
    this.clientMetrics.clear();
    this.clearAllDeferredCommandStubs();
    await Promise.all([...this.active.keys()].map((pluginId) => this.unloadPlugin(pluginId)));
    this.crossBus.clearAll();
    this.notifyStateChange();
  }

  private clearDeferredCommandStubs(pluginId: string): void {
    const entry = this.deferredCommandDisposers.get(pluginId);
    if (!entry) return;
    this.deferredCommandDisposers.delete(pluginId);
    entry.dispose();
  }

  private clearAllDeferredCommandStubs(): void {
    for (const entry of this.deferredCommandDisposers.values()) {
      entry.dispose();
    }
    this.deferredCommandDisposers.clear();
  }

  private syncDeferredCommandStubs(): void {
    for (const [pluginId, entry] of [...this.deferredCommandDisposers.entries()]) {
      const desired = this.latestDesiredById.get(pluginId);
      if (!desired || this.active.has(pluginId) || entry.digest !== desired.packageDigest) {
        this.clearDeferredCommandStubs(pluginId);
      }
    }
    for (const plugin of this.latestDesiredById.values()) {
      if (this.active.has(plugin.id)) continue;
      if (shouldActivatePluginEagerly(plugin.manifest.activationEvents)) continue;
      if (this.deferredCommandDisposers.has(plugin.id)) continue;
      const commands = plugin.manifest.contributes.commands?.filter((cmd) =>
        matchesPluginActivationEvent(plugin.manifest.activationEvents, `onCommand:${cmd.id}`),
      );
      if (!commands?.length) continue;
      const disposers: Array<() => void> = [];
      for (const cmd of commands) {
        const stubRun = async (args?: unknown): Promise<unknown> => {
          const activated = await this.activateByEvent(`onCommand:${cmd.id}`, plugin.id);
          if (!activated) {
            throw new PluginCommandUnavailableError(
              `Plugin "${plugin.id}" could not activate for command "${cmd.id}".`,
            );
          }
          const realCmd = this.registry
            .getCommands()
            .find(
              (item) => item.pluginId === plugin.id && item.id === cmd.id && item.run !== stubRun,
            );
          if (!realCmd) {
            throw new PluginCommandUnavailableError(
              `Command "${plugin.id}:${cmd.id}" was not registered after activation.`,
            );
          }
          return await realCmd.run(args);
        };
        disposers.push(
          this.registry.registerCommand(plugin.id, {
            id: cmd.id,
            title: cmd.title,
            shortcut: cmd.shortcut,
            when: cmd.when,
            run: stubRun,
          }),
        );
      }
      this.deferredCommandDisposers.set(plugin.id, {
        digest: plugin.packageDigest,
        dispose: () => {
          for (const dispose of disposers) dispose();
        },
      });
    }
  }

  private scheduleLoad(plugin: InstalledExternalPlugin): Promise<void> {
    const task = this.loadPlugin(plugin, this.registry.getActiveProjectId()).finally(() => {
      if (this.inflight.get(plugin.id) === task) {
        this.inflight.delete(plugin.id);
      }
      const latestDesired = this.latestDesiredById.get(plugin.id);
      if (
        latestDesired &&
        this.latestAllowTrustedHostPlugins &&
        !this.pendingReload &&
        !this.reloadTriggered &&
        !this.active.has(plugin.id) &&
        !this.inflight.has(plugin.id) &&
        this.failedDigests.get(plugin.id) !== latestDesired.packageDigest &&
        (shouldActivatePluginEagerly(latestDesired.manifest.activationEvents) ||
          this.demandedPluginIds.has(plugin.id) ||
          [...this.triggeredEvents].some((ev) =>
            matchesPluginActivationEvent(latestDesired.manifest.activationEvents, ev),
          ))
      ) {
        const loadedDigest = this.loadedRealmDigests.get(plugin.id);
        if (loadedDigest && loadedDigest !== latestDesired.packageDigest) {
          this.requestReloadOrDefer(this.latestIsStreamingRun);
          return;
        }
        void this.scheduleLoad(latestDesired);
      }
    });
    this.inflight.set(plugin.id, task);
    return task;
  }

  private isStillDesired(plugin: InstalledExternalPlugin): boolean {
    if (!this.latestAllowTrustedHostPlugins || this.pendingReload || this.reloadTriggered) {
      return false;
    }
    const desired = this.latestDesiredById.get(plugin.id);
    return Boolean(desired && desired.packageDigest === plugin.packageDigest);
  }

  private requestReloadOrDefer(isStreamingRun: boolean): boolean {
    if (isStreamingRun) {
      this.pendingReload = true;
      return false;
    }
    this.triggerReloadOnce();
    return true;
  }

  private triggerReloadOnce(): void {
    this.pendingReload = false;
    if (this.reloadTriggered) return;
    this.reloadTriggered = true;
    this.onRequestReload();
  }

  private createFrozenSdk(
    plugin: InstalledExternalPlugin,
    disposables: PluginDisposableStore,
  ): AtelierHostSDK {
    const contextApi = Object.freeze({
      getActiveProjectId: () => this.registry.getActiveProjectId(),
      onActiveProjectChange: (listener: (projectId: string | null) => void) => {
        if (disposables.isDisposed) return NOOP_DISPOSE;
        return bindDisposable(disposables, this.registry.onActiveProjectChange(listener));
      },
    });

    const assertActiveSdk = () => {
      if (disposables.isDisposed) {
        throw new Error(`插件「${plugin.id}」SDK 已释放，无法继续调用宿主接口。`);
      }
    };

    const storageApi = Object.freeze({
      get: async (key: string, scope = 'global') => {
        assertActiveSdk();
        return fetchPluginStorageItem(plugin.id, scope, key);
      },
      list: async (scope = 'global', prefix?: string) => {
        assertActiveSdk();
        return fetchPluginStorageItems(plugin.id, scope, { prefix });
      },
      put: async (key: string, value: unknown, scope = 'global') => {
        assertActiveSdk();
        return putPluginStorageItem(plugin.id, scope, key, value);
      },
      delete: async (key: string, scope = 'global') => {
        assertActiveSdk();
        return deletePluginStorageItem(plugin.id, scope, key);
      },
    });

    const resolveScopedProjectId = (options?: { projectId?: string | null }) =>
      options && 'projectId' in options
        ? (options.projectId ?? null)
        : this.registry.getActiveProjectId();

    const workerApi = Object.freeze({
      call: async <TResult = unknown>(
        method: string,
        params?: unknown,
        options?: { projectId?: string | null },
      ) => {
        assertActiveSdk();
        const projectId = resolveScopedProjectId(options);
        return (await callExternalPluginWorker(plugin.id, method, params, projectId)) as TResult;
      },
      openStream: async <TChunk = unknown, TResult = unknown>(
        method: string,
        params: unknown,
        handlers: Parameters<AtelierHostSDK['worker']['openStream']>[2],
        options?: { projectId?: string | null },
      ) => {
        if (disposables.isDisposed) {
          return Object.freeze({ streamId: '', cancel: NOOP_DISPOSE });
        }
        const projectId = resolveScopedProjectId(options);
        const sub = await this.wsClient.openStream<TChunk, TResult>(
          plugin.id,
          projectId,
          method,
          params,
          handlers as Parameters<PluginStreamingWsClient['openStream']>[4],
        );
        if (disposables.isDisposed) {
          sub.cancel();
          return Object.freeze({ streamId: sub.streamId, cancel: NOOP_DISPOSE });
        }
        return Object.freeze({
          streamId: sub.streamId,
          cancel: bindDisposable(disposables, () => sub.cancel()),
        });
      },
      onEvent: async (
        listener: Parameters<AtelierHostSDK['worker']['onEvent']>[0],
        options?: { projectId?: string | null },
      ) => {
        if (disposables.isDisposed) return NOOP_DISPOSE;
        const projectId = resolveScopedProjectId(options);
        const unsub = await this.wsClient.subscribeEvents(plugin.id, projectId, listener);
        if (disposables.isDisposed) {
          unsub();
          return NOOP_DISPOSE;
        }
        return bindDisposable(disposables, unsub);
      },
    });

    const uiApi = Object.freeze({
      registerSlot: (registration: Parameters<AtelierHostSDK['ui']['registerSlot']>[0]) => {
        if (disposables.isDisposed) return NOOP_DISPOSE;
        return bindDisposable(disposables, this.registry.registerSlot(plugin.id, registration));
      },
      registerCommand: (registration: Parameters<AtelierHostSDK['ui']['registerCommand']>[0]) => {
        if (disposables.isDisposed) return NOOP_DISPOSE;
        return bindDisposable(disposables, this.registry.registerCommand(plugin.id, registration));
      },
      registerSurface: (registration: Parameters<AtelierHostSDK['ui']['registerSurface']>[0]) => {
        if (disposables.isDisposed) return NOOP_DISPOSE;
        return bindDisposable(
          disposables,
          this.surfaceRegistry.registerSurface(plugin.id, registration),
        );
      },
      openSurface: (request: Parameters<AtelierHostSDK['ui']['openSurface']>[0]) => {
        if (disposables.isDisposed) return '';
        const manifestSurface = plugin.manifest.contributes.surfaces?.find(
          (surface) => surface.id === request.surfaceId,
        );
        if (manifestSurface?.placement === 'route') {
          return this.surfaceRegistry.requestRouteOpen(plugin.id, request);
        }
        return this.surfaceRegistry.openSurface(plugin.id, request);
      },
      closeSurface: (surfaceId: string, resourceKey?: string) => {
        if (disposables.isDisposed) return;
        this.surfaceRegistry.closeSurface(plugin.id, surfaceId, resourceKey);
      },
      focusSlot: (slot: 'ide-sidebar' | 'ide-bottom-panel', contributionId?: string) => {
        if (disposables.isDisposed) return false;
        const trimmedId = typeof contributionId === 'string' ? contributionId.trim() : '';
        const targetKey = trimmedId ? buildSlotItemKey(plugin.id, trimmedId) : null;
        if (trimmedId) {
          const registered = this.registry
            .getSlotItems(slot)
            .some((item) => item.pluginId === plugin.id && item.id === trimmedId);
          if (!registered) return false;
        }
        if (slot === 'ide-bottom-panel') {
          if (targetKey) {
            workbenchNavigationStore.setActiveBottomPanelKey(targetKey);
          }
          workbenchNavigationStore.setBottomPanelOpen(true);
          return true;
        }
        if (slot === 'ide-sidebar') {
          if (targetKey) {
            workbenchNavigationStore.setActiveSidebarKey(targetKey);
          }
          workbenchNavigationStore.setSidebarOpen(true);
          return true;
        }
        return false;
      },
      registerFileViewer: (
        registration: Parameters<NonNullable<AtelierHostSDK['ui']['registerFileViewer']>>[0],
      ) => {
        if (disposables.isDisposed) return NOOP_DISPOSE;
        return bindDisposable(
          disposables,
          this.fileViewerRegistry.register(plugin.id, registration),
        );
      },
      getFileViewers: (filePath: string) => this.fileViewerRegistry.getForFile(filePath),
      subscribeFileViewers: (listener: () => void) => {
        if (disposables.isDisposed) return NOOP_DISPOSE;
        return bindDisposable(disposables, this.fileViewerRegistry.subscribe(listener));
      },
      getPreferredFileViewer: (extension: string) =>
        this.fileViewerRegistry.getPreferredViewer(extension),
      setPreferredFileViewer: (extension: string, viewerId: string | null) => {
        if (disposables.isDisposed) return;
        this.fileViewerRegistry.setPreferredViewer(extension, viewerId);
      },
      toast: (options: Parameters<AtelierHostSDK['ui']['toast']>[0]) => {
        if (disposables.isDisposed) return NOOP_DISPOSE;
        return this.toastStore.show({ ...options, sourcePluginId: plugin.id });
      },
      components: HOST_UI_COMPONENTS,
    });

    const grantedPermissions = new Set(plugin.grantedPermissions);
    const pluginAbortController = new AbortController();
    disposables.add(() => pluginAbortController.abort());

    const diagnosticsBridge = createWorkbenchDiagnosticsBridge({
      isDisposed: () => disposables.isDisposed,
      getActiveProjectId: () => workbenchPluginBridge.getActiveContext().projectId,
      signal: pluginAbortController.signal,
      registerCleanup: (dispose) => disposables.add(dispose),
    });
    const editorExtensionsBridge = createWorkbenchEditorExtensionsBridge({
      isDisposed: () => disposables.isDisposed,
      getActiveProjectId: () => workbenchPluginBridge.getActiveContext().projectId,
      signal: pluginAbortController.signal,
      registerCleanup: (dispose) => disposables.add(dispose),
    });

    const workbenchApi: AtelierHostSDK['workbench'] = Object.freeze<AtelierHostSDK['workbench']>({
      getModuleStatus: (moduleId) => {
        if (disposables.isDisposed) {
          return { enabled: false, availability: 'unavailable' };
        }
        return workbenchPluginBridge.getModuleStatus(moduleId);
      },
      openPanel: async (panelId) => {
        if (disposables.isDisposed) return { ok: false, reason: 'aborted' };
        return workbenchPluginBridge.openPanel(panelId);
      },
      terminal: Object.freeze<AtelierHostSDK['workbench']['terminal']>({
        isAvailable: () => {
          if (disposables.isDisposed || !grantedPermissions.has('terminal')) return false;
          const status = workbenchPluginBridge.getModuleStatus('atelier.terminal');
          const ctx = workbenchPluginBridge.getActiveContext();
          return status.enabled && status.availability !== 'unavailable' && Boolean(ctx.sessionId);
        },
        open: async () => {
          if (disposables.isDisposed) return { ok: false, reason: 'aborted' };
          return workbenchPluginBridge.openPanel('atelier.terminal');
        },
        runInTab: async (request) => {
          if (disposables.isDisposed) return { ok: false, reason: 'aborted' };
          if (!grantedPermissions.has('terminal')) {
            return {
              ok: false,
              reason: 'permission-denied',
              message: `Plugin "${plugin.id}" does not hold the "terminal" permission.`,
            };
          }
          const initialCtx = workbenchPluginBridge.getActiveContext();
          const result = await workbenchPluginBridge.runInTerminal(
            plugin.id,
            request,
            pluginAbortController.signal,
          );
          if (disposables.isDisposed) return { ok: false, reason: 'aborted' };
          const currentCtx = workbenchPluginBridge.getActiveContext();
          if (
            (initialCtx.sessionId && initialCtx.sessionId !== currentCtx.sessionId) ||
            (initialCtx.projectId && initialCtx.projectId !== currentCtx.projectId)
          ) {
            return { ok: false, reason: 'aborted' };
          }
          return result;
        },
      }),
      files: Object.freeze<AtelierHostSDK['workbench']['files']>({
        openPreview: async (request) => {
          if (disposables.isDisposed) return { ok: false, reason: 'aborted' };
          return workbenchPluginBridge.openFilePreview(request);
        },
        readContent: (request) => diagnosticsBridge.readFileContent(request),
        saveContent: (request) => diagnosticsBridge.saveFileContent(request),
        getRawUrl: (request) => {
          if (disposables.isDisposed) return null;
          const targetProjectId =
            request.projectId === undefined
              ? workbenchPluginBridge.getActiveContext().projectId
              : request.projectId;
          const trimmedPath = request.path.trim();
          if (!targetProjectId || !trimmedPath || trimmedPath.startsWith('@external/')) {
            return null;
          }
          const params = new URLSearchParams({ path: trimmedPath });
          if (request.cacheBust !== undefined && request.cacheBust !== '') {
            params.set('v', String(request.cacheBust));
          }
          return `/api/projects/${encodeURIComponent(targetProjectId)}/files/raw?${params.toString()}`;
        },
      }),
      git: Object.freeze<AtelierHostSDK['workbench']['git']>({
        isAvailable: () => {
          if (disposables.isDisposed) return false;
          const status = workbenchPluginBridge.getModuleStatus('atelier.git');
          const ctx = workbenchPluginBridge.getActiveContext();
          return status.enabled && status.availability !== 'unavailable' && Boolean(ctx.projectId);
        },
        openPanel: async (request) => {
          if (disposables.isDisposed) return { ok: false, reason: 'aborted' };
          return workbenchPluginBridge.openGitPanel(request ?? {});
        },
        openDiff: async (request) => {
          if (disposables.isDisposed) return { ok: false, reason: 'aborted' };
          return workbenchPluginBridge.openGitDiff(request ?? {});
        },
      }),
      browser: Object.freeze<AtelierHostSDK['workbench']['browser']>({
        isAvailable: () => {
          if (disposables.isDisposed) return false;
          const status = workbenchPluginBridge.getModuleStatus('atelier.browser');
          const ctx = workbenchPluginBridge.getActiveContext();
          return status.enabled && status.availability !== 'unavailable' && Boolean(ctx.sessionId);
        },
        openUrl: async (request) => {
          if (disposables.isDisposed) return { ok: false, reason: 'aborted' };
          return workbenchPluginBridge.openBrowserUrl(request);
        },
      }),
      chat: Object.freeze<AtelierHostSDK['workbench']['chat']>({
        insertToComposer: async (request) => {
          if (disposables.isDisposed) return { ok: false, reason: 'aborted' };
          return workbenchPluginBridge.insertToComposer(request);
        },
      }),
      diagnostics: diagnosticsBridge.diagnostics,
      editorExtensions: editorExtensionsBridge,
      getShortcutPreferences: () => {
        const prefs = getRuntimeShortcutPreferences();
        return {
          enabled: prefs.enabled,
          editorKeymapMode: prefs.editorKeymapMode ?? 'default',
          editorBindings: prefs.editorBindings ?? {},
        };
      },
      onDidChangeShortcutPreferences: (listener) => {
        if (disposables.isDisposed) return () => undefined;
        const unsubscribe = subscribeRuntimeShortcutPreferences((prefs) => {
          if (disposables.isDisposed) return;
          listener({
            enabled: prefs.enabled,
            editorKeymapMode: prefs.editorKeymapMode ?? 'default',
            editorBindings: prefs.editorBindings ?? {},
          });
        });
        disposables.add(unsubscribe);
        return unsubscribe;
      },
      setEditorKeymapMode: async (mode) => {
        if (disposables.isDisposed) return { ok: false, reason: 'aborted' };
        const prev = getRuntimeShortcutPreferences();
        const optimistic = { ...prev, editorKeymapMode: mode };
        setRuntimeShortcutPreferences(optimistic);
        try {
          const saved = shortcutPreferencesSchema.parse(
            await hostApiRequest('/api/settings/shortcuts', {
              method: 'PATCH',
              body: optimistic,
            }),
          );
          setRuntimeShortcutPreferences(saved);
          return { ok: true };
        } catch (err) {
          setRuntimeShortcutPreferences(prev);
          return {
            ok: false,
            reason: 'error',
            message: err instanceof Error ? err.message : 'Failed to update keymap mode',
          };
        }
      },
    });

    const commandsApi: AtelierHostSDK['commands'] = Object.freeze<AtelierHostSDK['commands']>({
      execute: async <TResult = unknown>(qualifiedId: string, args?: unknown) => {
        if (disposables.isDisposed) {
          return { ok: false, reason: 'aborted' } as const;
        }
        return this.crossBus.executeCommand<TResult>(qualifiedId, args, {
          registry: this.registry,
          activateByEvent: (event, targetPluginId) => this.activateByEvent(event, targetPluginId),
        });
      },
      isAvailable: (qualifiedId: string) => {
        if (disposables.isDisposed) return false;
        return this.crossBus.isCommandAvailable(qualifiedId, {
          registry: this.registry,
          isPluginDeferredCommand: (targetPluginId, commandId) => {
            const desired = this.latestDesiredById.get(targetPluginId);
            if (!desired) return false;
            return matchesPluginActivationEvent(
              desired.manifest.activationEvents,
              `onCommand:${commandId}`,
            );
          },
        });
      },
      listAvailable: () => {
        if (disposables.isDisposed) return Object.freeze([]);
        return this.crossBus.listAvailableCommands({ registry: this.registry });
      },
    });

    const eventsApi: AtelierHostSDK['events'] = Object.freeze<AtelierHostSDK['events']>({
      emit: (eventName: string, payload?: unknown) => {
        if (disposables.isDisposed) return;
        this.crossBus.emitEvent(plugin.id, eventName, payload);
      },
      on: (qualifiedEvent, listener) => {
        if (disposables.isDisposed) return NOOP_DISPOSE;
        return bindDisposable(disposables, this.crossBus.onEvent(qualifiedEvent, listener));
      },
    });

    return Object.freeze({
      sdkVersion: ATELIER_HOST_SDK_VERSION,
      pluginId: plugin.id,
      pluginVersion: plugin.manifest.version,
      context: contextApi,
      storage: storageApi,
      worker: workerApi,
      ui: uiApi,
      commands: commandsApi,
      events: eventsApi,
      workbench: workbenchApi,
    });
  }

  private async loadPlugin(
    plugin: InstalledExternalPlugin,
    activeProjectId: string | null,
  ): Promise<void> {
    const uiBundle = plugin.manifest.uiBundle;
    if (!uiBundle) return;

    const pendingUnload = this.unloading.get(plugin.id);
    if (pendingUnload) {
      await pendingUnload;
      if (!this.isStillDesired(plugin)) return;
    }

    const moduleUrl = buildTrustedAssetUrl(plugin, uiBundle, activeProjectId);
    const disposables = new PluginDisposableStore();
    const activationStartedAt = this.nowMs();
    try {
      this.loadedRealmDigests.set(plugin.id, plugin.packageDigest);
      const mod = await this.importModule(moduleUrl);

      if (!this.isStillDesired(plugin)) {
        disposables.dispose();
        this.registry.unregisterPlugin(plugin.id);
        this.surfaceRegistry.unregisterPlugin(plugin.id);
        this.fileViewerRegistry.unregisterPlugin(plugin.id);
        removePluginContributedExtensions(plugin.id);
        this.wsClient.closePlugin(plugin.id);
        if (this.pendingReload) {
          this.requestReloadOrDefer(this.latestIsStreamingRun);
        }
        return;
      }

      if (!mod || typeof mod.activate !== 'function') {
        throw new Error(`Trusted plugin "${plugin.id}" does not export activate(sdk).`);
      }
      const sdk = this.createFrozenSdk(plugin, disposables);
      const handle = await mod.activate(sdk);
      if (handle) {
        disposables.add(handle);
      }

      if (!this.isStillDesired(plugin)) {
        disposables.dispose();
        this.registry.unregisterPlugin(plugin.id);
        this.surfaceRegistry.unregisterPlugin(plugin.id);
        this.fileViewerRegistry.unregisterPlugin(plugin.id);
        removePluginContributedExtensions(plugin.id);
        this.wsClient.closePlugin(plugin.id);
        await runBoundedDeactivate(mod, this.deactivateTimeoutMs);
        if (this.pendingReload) {
          this.requestReloadOrDefer(this.latestIsStreamingRun);
        }
        return;
      }

      const rawDuration = this.nowMs() - activationStartedAt;
      const durationMs =
        Number.isFinite(rawDuration) && rawDuration >= 0 ? Math.round(rawDuration * 10) / 10 : 0;
      const prevMetrics = this.clientMetrics.get(plugin.id);
      const sameDigest = prevMetrics?.digest === plugin.packageDigest;
      this.clientMetrics.set(plugin.id, {
        digest: plugin.packageDigest,
        coldActivationMs: durationMs,
        activationCount: (sameDigest ? prevMetrics.activationCount : 0) + 1,
        lastError: null,
      });

      this.clearDeferredCommandStubs(plugin.id);
      setPluginContributedExtensions(
        plugin.id,
        plugin.manifest.trustLevel ?? 'sandboxed',
        plugin.manifest.contributes.editorExtensions,
      );
      this.active.set(plugin.id, {
        pluginId: plugin.id,
        digest: plugin.packageDigest,
        module: mod,
        disposables,
      });
      this.notifyStateChange();
    } catch (error) {
      this.failedDigests.set(plugin.id, plugin.packageDigest);
      const prevMetrics = this.clientMetrics.get(plugin.id);
      const sameDigest = prevMetrics?.digest === plugin.packageDigest;
      this.clientMetrics.set(plugin.id, {
        digest: plugin.packageDigest,
        coldActivationMs: sameDigest ? prevMetrics.coldActivationMs : null,
        activationCount: sameDigest ? prevMetrics.activationCount : 0,
        lastError: formatDiagnosticError(error),
      });
      this.clearDeferredCommandStubs(plugin.id);
      disposables.dispose();
      this.registry.unregisterPlugin(plugin.id);
      this.surfaceRegistry.unregisterPlugin(plugin.id);
      this.fileViewerRegistry.unregisterPlugin(plugin.id);
      removePluginContributedExtensions(plugin.id);
      this.wsClient.closePlugin(plugin.id);
      this.toastStore.dismissByPlugin(plugin.id, { keepErrors: true });
      this.notifyStateChange();
      console.error(`[atelier-plugin] Failed to activate trusted plugin "${plugin.id}":`, error);
    }
  }

  private unloadPlugin(pluginId: string): Promise<void> {
    this.clearDeferredCommandStubs(pluginId);
    this.demandedPluginIds.delete(pluginId);
    const existingUnload = this.unloading.get(pluginId);
    if (existingUnload) return existingUnload;

    removePluginContributedExtensions(pluginId);
    const entry = this.active.get(pluginId);
    if (!entry) return Promise.resolve();
    this.active.delete(pluginId);
    entry.disposables.dispose();
    this.notifyStateChange();
    this.registry.unregisterPlugin(pluginId);
    this.surfaceRegistry.unregisterPlugin(pluginId);
    this.fileViewerRegistry.unregisterPlugin(pluginId);
    removePluginContributedExtensions(pluginId);
    this.wsClient.closePlugin(pluginId);
    this.toastStore.dismissByPlugin(pluginId);

    const task = runBoundedDeactivate(entry.module, this.deactivateTimeoutMs).finally(() => {
      if (this.unloading.get(pluginId) === task) {
        this.unloading.delete(pluginId);
      }
    });
    this.unloading.set(pluginId, task);
    return task;
  }
}

export const trustedPluginLoader = new TrustedHostPluginLoader();
