/**
 * @file 负责按需加载、激活、停用 Tier 2 受信宿主扩展 ESM 模块，并在总开关关闭或升级后触发受控渲染层软刷新净空。
 * @implementation 构造冻结版 AtelierHostSDK 并委托现有 use-query/plugins 传输层；使用 PluginDisposableStore 与复合幂等 disposer 回收全部 Slot/Command/监听器；在异步导入与激活后二次校验最新同步状态防竞态；当渲染生命周期曾加载任意 Tier 2 ESM 且发生停用/升级/总开关关闭时，若有活跃运行则延迟至空闲后执行软刷新。
 * @updated 2026-12-17T13:20:00+08:00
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
import { PluginDisposableStore } from '../lifecycle';
import { trustedPluginRegistry, type TrustedPluginContributionRegistry } from './slot-registry';

const DIGEST_64_HEX = /^[a-f0-9]{64}$/u;

export interface TrustedPluginSyncTarget {
  readonly plugin: InstalledExternalPlugin;
  readonly enabled: boolean;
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
  const versionKey = plugin.source.kind === 'github' ? plugin.source.commitSha : 'local';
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

export class TrustedHostPluginLoader {
  private readonly registry: TrustedPluginContributionRegistry;
  private readonly importModule: TrustedModuleImporter;
  private readonly onRequestReload: () => void;
  private readonly active = new Map<string, ActiveTrustedPluginEntry>();
  private readonly inflight = new Map<string, Promise<void>>();
  private latestDesiredById = new Map<string, InstalledExternalPlugin>();
  private latestAllowTrustedHostPlugins = false;
  private latestIsStreamingRun = false;
  private hasEverLoadedTrustedBundle = false;
  private pendingReload = false;
  private reloadTriggered = false;

  constructor(options?: {
    registry?: TrustedPluginContributionRegistry;
    importModule?: TrustedModuleImporter;
    onRequestReload?: () => void;
  }) {
    this.registry = options?.registry ?? trustedPluginRegistry;
    this.importModule = options?.importModule ?? defaultImporter;
    this.onRequestReload = options?.onRequestReload ?? defaultReload;
  }

  getActivePluginIds(): string[] {
    return [...this.active.keys()];
  }

  hasPendingReload(): boolean {
    return this.pendingReload;
  }

  async sync(input: TrustedPluginSyncInput): Promise<void> {
    this.registry.setActiveProjectId(input.activeProjectId);

    const desiredById = new Map<string, InstalledExternalPlugin>();
    if (input.allowTrustedHostPlugins) {
      for (const target of input.targets) {
        if (target.enabled && isApprovedTrustedHost(target.plugin)) {
          desiredById.set(target.plugin.id, target.plugin);
        }
      }
    }

    this.latestAllowTrustedHostPlugins = input.allowTrustedHostPlugins;
    this.latestIsStreamingRun = input.isStreamingRun;
    this.latestDesiredById = desiredById;

    let invalidatedLoadedPlugin = false;

    for (const [pluginId, entry] of [...this.active.entries()]) {
      const desired = desiredById.get(pluginId);
      if (!desired || desired.packageDigest !== entry.digest) {
        await this.unloadPlugin(pluginId);
        invalidatedLoadedPlugin = true;
      }
    }

    if (!this.latestAllowTrustedHostPlugins && this.hasEverLoadedTrustedBundle) {
      invalidatedLoadedPlugin = true;
    }

    if (invalidatedLoadedPlugin && this.hasEverLoadedTrustedBundle) {
      if (this.requestReloadOrDefer(this.latestIsStreamingRun)) {
        return;
      }
    }

    if (this.pendingReload && !this.latestIsStreamingRun) {
      this.triggerReloadOnce();
      return;
    }

    if (!this.latestAllowTrustedHostPlugins) return;

    const loads: Promise<void>[] = [];
    for (const plugin of this.latestDesiredById.values()) {
      if (this.active.has(plugin.id) || this.inflight.has(plugin.id)) continue;
      const task = this.loadPlugin(plugin, input.activeProjectId).finally(() => {
        if (this.inflight.get(plugin.id) === task) {
          this.inflight.delete(plugin.id);
        }
      });
      this.inflight.set(plugin.id, task);
      loads.push(task);
    }

    if (loads.length > 0) {
      await Promise.allSettled(loads);
    }
  }

  async disposeAll(): Promise<void> {
    this.latestAllowTrustedHostPlugins = false;
    this.latestDesiredById = new Map();
    for (const pluginId of [...this.active.keys()]) {
      await this.unloadPlugin(pluginId);
    }
  }

  private isStillDesired(plugin: InstalledExternalPlugin): boolean {
    if (!this.latestAllowTrustedHostPlugins) return false;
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
      const mod = await this.importModule(moduleUrl);
      this.hasEverLoadedTrustedBundle = true;

      if (!this.isStillDesired(plugin)) {
        disposables.dispose();
        this.registry.unregisterPlugin(plugin.id);
        this.requestReloadOrDefer(this.latestIsStreamingRun);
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
        try {
          await mod.deactivate?.();
        } catch {
          /* Isolate plugin deactivate errors during stale activation rollback. */
        }
        this.requestReloadOrDefer(this.latestIsStreamingRun);
        return;
      }

      this.active.set(plugin.id, {
        pluginId: plugin.id,
        digest: plugin.packageDigest,
        module: mod,
        disposables,
      });
    } catch (error) {
      disposables.dispose();
      this.registry.unregisterPlugin(plugin.id);
      console.error(`[atelier-plugin] Failed to activate trusted plugin "${plugin.id}":`, error);
    }
  }

  private async unloadPlugin(pluginId: string): Promise<void> {
    const entry = this.active.get(pluginId);
    if (!entry) return;
    this.active.delete(pluginId);
    entry.disposables.dispose();
    this.registry.unregisterPlugin(pluginId);
    try {
      await entry.module.deactivate?.();
    } catch {
      /* Isolate plugin deactivate errors during host cleanup. */
    }
  }
}

export const trustedPluginLoader = new TrustedHostPluginLoader();
