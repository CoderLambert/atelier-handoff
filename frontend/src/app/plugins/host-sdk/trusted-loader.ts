/**
 * @file 负责按需加载、激活、停用 Tier 2 受信宿主扩展 ESM 模块，并在总开关关闭、卸载、显式停用或升级后触发受控渲染层软刷新净空。
 * @implementation 构造冻结版 AtelierHostSDK 并委托现有 use-query/plugins 传输层；使用 PluginDisposableStore 与复合幂等 disposer 回收全部 Slot/Command/监听器；区分常规切换项目（仅卸载 UI 贡献点不刷新窗口）与真正需要 V8 模块缓存驱逐的场景（总开关关闭/卸载/摘要变更/显式停用）；流式运行挂起刷新期间冻结新模块加载，并对激活抛错摘要做熔断防无限重试。
 * @updated 2026-12-17T21:50:00+08:00
 */
import {
  ATELIER_HOST_SDK_VERSION,
  type AtelierHostSDK,
  type AtelierTrustedPluginModule,
  type InstalledExternalPlugin,
} from '@shared/plugins';
import { callExternalPluginWorker } from '@/use-query/plugins/use-call-plugin-worker';
import { deletePluginStorageItem } from '@/use-query/plugins/use-delete-plugin-storage';
import { fetchPluginStorageItems } from '@/use-query/plugins/use-plugin-storage';
import { fetchPluginStorageItem } from '@/use-query/plugins/use-plugin-storage-item';
import { putPluginStorageItem } from '@/use-query/plugins/use-put-plugin-storage';
import { CodeViewer } from '@components/code/code-viewer';
import { DiffBlock } from '@components/code/diff-block';
import { hostToastStore, type HostToastStore } from '@components/ui/toast-store';
import { PluginDisposableStore } from '../lifecycle';
import { pluginSurfaceRegistry, type PluginSurfaceRegistry } from '../surfaces/surface-store';
import { trustedPluginRegistry, type TrustedPluginContributionRegistry } from './slot-registry';

const DIGEST_64_HEX = /^[a-f0-9]{64}$/u;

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

export function buildTrustedAssetUrl(
  plugin: InstalledExternalPlugin,
  relativePath: string,
  projectId?: string | null,
): string {
  const versionKey =
    plugin.source.kind === 'github'
      ? plugin.source.commitSha
      : DIGEST_64_HEX.test(plugin.packageDigest)
        ? `local-${plugin.packageDigest.slice(0, 16)}`
        : 'local';
  const segments = relativePath
    .replace(/^\/+/u, '')
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment));
  const basePath = `/api/plugins/${encodeURIComponent(plugin.id)}/trusted-assets/${encodeURIComponent(versionKey)}/${segments.join('/')}`;
  const params = new URLSearchParams();
  if (projectId) params.set('projectId', projectId);
  if (plugin.packageDigest) params.set('digest', plugin.packageDigest.slice(0, 12));
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

function isApprovedTrustedHost(plugin: InstalledExternalPlugin): boolean {
  return (
    plugin.trustLevel === 'trusted-host' &&
    Boolean(plugin.manifest.uiBundle) &&
    DIGEST_64_HEX.test(plugin.packageDigest) &&
    plugin.trustedApprovedDigest === plugin.packageDigest
  );
}

function bindDisposable(disposables: PluginDisposableStore, unsub: () => void): () => void {
  let disposed = false;
  const invokeOnce = () => {
    if (disposed) return;
    disposed = true;
    unsub();
  };
  const detach = disposables.add(invokeOnce);
  return () => {
    if (disposed) return;
    detach();
    invokeOnce();
  };
}

const defaultImporter: TrustedModuleImporter = async (url) => {
  const loaded: unknown = await import(/* @vite-ignore */ url);
  return loaded as AtelierTrustedPluginModule;
};

const defaultReload = () => {
  if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
    window.location.reload();
  }
};

const HOST_UI_COMPONENTS = Object.freeze({
  DiffBlock,
  CodeViewer,
});

export class TrustedHostPluginLoader {
  private readonly registry: TrustedPluginContributionRegistry;
  private readonly surfaceRegistry: PluginSurfaceRegistry;
  private readonly toastStore: HostToastStore;
  private readonly importModule: TrustedModuleImporter;
  private readonly onRequestReload: () => void;
  private readonly active = new Map<string, ActiveTrustedPluginEntry>();
  private readonly inflight = new Map<string, Promise<void>>();
  private readonly loadedRealmDigests = new Map<string, string>();
  private readonly failedDigests = new Map<string, string>();
  private readonly prevEnabledById = new Map<string, boolean>();
  private readonly prevEnabledInAnyScopeById = new Map<string, boolean>();
  private prevActiveProjectId: string | null | undefined = undefined;
  private latestDesiredById = new Map<string, InstalledExternalPlugin>();
  private latestAllowTrustedHostPlugins = false;
  private latestIsStreamingRun = false;
  private pendingReload = false;
  private reloadTriggered = false;

  constructor(options?: {
    registry?: TrustedPluginContributionRegistry;
    surfaceRegistry?: PluginSurfaceRegistry;
    toastStore?: HostToastStore;
    importModule?: TrustedModuleImporter;
    onRequestReload?: () => void;
  }) {
    this.registry = options?.registry ?? trustedPluginRegistry;
    this.surfaceRegistry = options?.surfaceRegistry ?? pluginSurfaceRegistry;
    this.toastStore = options?.toastStore ?? hostToastStore;
    this.importModule = options?.importModule ?? defaultImporter;
    this.onRequestReload = options?.onRequestReload ?? defaultReload;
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

  async sync(input: TrustedPluginSyncInput): Promise<void> {
    const projectChanged =
      this.prevActiveProjectId !== undefined && this.prevActiveProjectId !== input.activeProjectId;
    this.prevActiveProjectId = input.activeProjectId;
    this.registry.setActiveProjectId(input.activeProjectId);

    const targetById = new Map<string, TrustedPluginSyncTarget>();
    const desiredById = new Map<string, InstalledExternalPlugin>();
    for (const target of input.targets) {
      targetById.set(target.plugin.id, target);
      if (input.allowTrustedHostPlugins && target.enabled && isApprovedTrustedHost(target.plugin)) {
        desiredById.set(target.plugin.id, target.plugin);
      }
    }

    for (const [failedId, failedDigest] of [...this.failedDigests.entries()]) {
      const desired = desiredById.get(failedId);
      if (!desired || desired.packageDigest !== failedDigest) {
        this.failedDigests.delete(failedId);
      }
    }

    this.latestAllowTrustedHostPlugins = input.allowTrustedHostPlugins;
    this.latestIsStreamingRun = input.isStreamingRun;
    this.latestDesiredById = desiredById;

    // Evaluate realm eviction and advance prevEnabled* snapshots synchronously before any await
    // so overlapping sync() calls during an async deactivate() cannot observe torn state.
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

    for (const [pluginId, entry] of [...this.active.entries()]) {
      const desired = desiredById.get(pluginId);
      if (!desired || desired.packageDigest !== entry.digest) {
        await this.unloadPlugin(pluginId);
      }
    }

    if (this.pendingReload) {
      if (!this.latestIsStreamingRun) {
        this.triggerReloadOnce();
      }
      return;
    }

    if (!this.latestAllowTrustedHostPlugins || this.reloadTriggered) return;

    const loads: Promise<void>[] = [];
    for (const plugin of this.latestDesiredById.values()) {
      if (this.active.has(plugin.id) || this.inflight.has(plugin.id)) continue;
      if (this.failedDigests.get(plugin.id) === plugin.packageDigest) continue;
      loads.push(this.scheduleLoad(plugin));
    }

    if (loads.length > 0) {
      await Promise.allSettled(loads);
    }
  }

  async disposeAll(): Promise<void> {
    this.latestAllowTrustedHostPlugins = false;
    this.latestDesiredById = new Map();
    this.failedDigests.clear();
    for (const pluginId of [...this.active.keys()]) {
      await this.unloadPlugin(pluginId);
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
        this.failedDigests.get(plugin.id) !== latestDesired.packageDigest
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
      onActiveProjectChange: (listener: (projectId: string | null) => void) =>
        bindDisposable(disposables, this.registry.onActiveProjectChange(listener)),
    });

    const storageApi = Object.freeze({
      get: (key: string, scope = 'global') => fetchPluginStorageItem(plugin.id, scope, key),
      list: (scope = 'global', prefix?: string) =>
        fetchPluginStorageItems(plugin.id, scope, { prefix }),
      put: (key: string, value: unknown, scope = 'global') =>
        putPluginStorageItem(plugin.id, scope, key, value),
      delete: (key: string, scope = 'global') => deletePluginStorageItem(plugin.id, scope, key),
    });

    const workerApi = Object.freeze({
      call: async <TResult = unknown>(
        method: string,
        params?: unknown,
        options?: { projectId?: string | null },
      ) => {
        const projectId =
          options && 'projectId' in options
            ? (options.projectId ?? null)
            : this.registry.getActiveProjectId();
        return (await callExternalPluginWorker(plugin.id, method, params, projectId)) as TResult;
      },
    });

    const uiApi = Object.freeze({
      registerSlot: (registration: Parameters<AtelierHostSDK['ui']['registerSlot']>[0]) =>
        bindDisposable(disposables, this.registry.registerSlot(plugin.id, registration)),
      registerCommand: (registration: Parameters<AtelierHostSDK['ui']['registerCommand']>[0]) =>
        bindDisposable(disposables, this.registry.registerCommand(plugin.id, registration)),
      registerSurface: (registration: Parameters<AtelierHostSDK['ui']['registerSurface']>[0]) =>
        bindDisposable(disposables, this.surfaceRegistry.registerSurface(plugin.id, registration)),
      openSurface: (request: Parameters<AtelierHostSDK['ui']['openSurface']>[0]) =>
        this.surfaceRegistry.openSurface(plugin.id, request),
      closeSurface: (surfaceId: string, resourceKey?: string) =>
        this.surfaceRegistry.closeSurface(plugin.id, surfaceId, resourceKey),
      toast: (options: Parameters<AtelierHostSDK['ui']['toast']>[0]) => {
        if (disposables.isDisposed) return () => {};
        return this.toastStore.show({ ...options, sourcePluginId: plugin.id });
      },
      components: HOST_UI_COMPONENTS,
    });

    return Object.freeze({
      sdkVersion: ATELIER_HOST_SDK_VERSION,
      pluginId: plugin.id,
      pluginVersion: plugin.manifest.version,
      context: contextApi,
      storage: storageApi,
      worker: workerApi,
      ui: uiApi,
    });
  }

  private async loadPlugin(
    plugin: InstalledExternalPlugin,
    activeProjectId: string | null,
  ): Promise<void> {
    const uiBundle = plugin.manifest.uiBundle;
    if (!uiBundle) return;

    const moduleUrl = buildTrustedAssetUrl(plugin, uiBundle, activeProjectId);
    const disposables = new PluginDisposableStore();
    try {
      this.loadedRealmDigests.set(plugin.id, plugin.packageDigest);
      const mod = await this.importModule(moduleUrl);

      if (!this.isStillDesired(plugin)) {
        disposables.dispose();
        this.registry.unregisterPlugin(plugin.id);
        this.surfaceRegistry.unregisterPlugin(plugin.id);
        this.toastStore.dismissByPlugin(plugin.id);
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
        this.toastStore.dismissByPlugin(plugin.id);
        try {
          await mod.deactivate?.();
        } catch {
          /* Isolate plugin deactivate errors during stale activation rollback. */
        }
        if (this.pendingReload) {
          this.requestReloadOrDefer(this.latestIsStreamingRun);
        }
        return;
      }

      this.active.set(plugin.id, {
        pluginId: plugin.id,
        digest: plugin.packageDigest,
        module: mod,
        disposables,
      });
    } catch (error) {
      this.failedDigests.set(plugin.id, plugin.packageDigest);
      disposables.dispose();
      this.registry.unregisterPlugin(plugin.id);
      this.surfaceRegistry.unregisterPlugin(plugin.id);
      this.toastStore.dismissByPlugin(plugin.id);
      console.error(`[atelier-plugin] Failed to activate trusted plugin "${plugin.id}":`, error);
    }
  }

  private async unloadPlugin(pluginId: string): Promise<void> {
    const entry = this.active.get(pluginId);
    if (!entry) return;
    this.active.delete(pluginId);
    entry.disposables.dispose();
    this.registry.unregisterPlugin(pluginId);
    this.surfaceRegistry.unregisterPlugin(pluginId);
    this.toastStore.dismissByPlugin(pluginId);
    try {
      await entry.module.deactivate?.();
    } catch {
      /* Isolate plugin deactivate errors during host cleanup. */
    }
  }
}

export const trustedPluginLoader = new TrustedHostPluginLoader();
