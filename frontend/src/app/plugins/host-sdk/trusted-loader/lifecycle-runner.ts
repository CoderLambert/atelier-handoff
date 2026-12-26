/**
 * @file Tier 2 受信宿主插件的加载、激活、错误回收与资源清理执行器。
 * @implementation 承接单个插件 ESM 模块导入、冻结 SDK 激活、激活耗时统计、编辑器扩展注册与失败/卸载资源清理。
 * @updated 2026-12-26T07:02:00-08:00
 */
import type { InstalledExternalPlugin } from '@shared/plugins';
import {
  removePluginContributedExtensions,
  setPluginContributedExtensions,
} from '@/app/editor-extensions/contributed-store';
import type { HostToastStore } from '@components/ui/toast-store';
import { PluginDisposableStore } from '@/app/plugins/lifecycle';
import type { PluginSurfaceRegistry } from '@/app/plugins/surfaces/surface-store';
import type { CrossPluginBus } from '../cross-plugin-bus';
import type { FileViewerRegistry } from '../file-viewer-registry';
import { buildTrustedAssetUrl, runBoundedDeactivate } from '../loader-helpers';
import type { TrustedPluginContributionRegistry } from '../slot-registry';
import type { PluginStreamingWsClient } from '../ws-client';
import { createFrozenPluginSdk, type FrozenSdkFactoryDeps } from './sdk-factory';
import {
  formatDiagnosticError,
  type ActiveTrustedPluginEntry,
  type ClientPluginMetrics,
  type TrustedModuleImporter,
} from './types';

export interface PluginResourceRegistries {
  readonly registry: TrustedPluginContributionRegistry;
  readonly surfaceRegistry: PluginSurfaceRegistry;
  readonly fileViewerRegistry: FileViewerRegistry;
  readonly toastStore: HostToastStore;
  readonly wsClient: PluginStreamingWsClient;
  readonly crossBus: CrossPluginBus;
}

export function cleanupTrustedPluginResources(
  regs: PluginResourceRegistries,
  pluginId: string,
  disposables: PluginDisposableStore,
  keepToastErrors = false,
): void {
  disposables.dispose();
  regs.registry.unregisterPlugin(pluginId);
  regs.surfaceRegistry.unregisterPlugin(pluginId);
  regs.fileViewerRegistry.unregisterPlugin(pluginId);
  removePluginContributedExtensions(pluginId);
  regs.wsClient.closePlugin(pluginId);
  regs.crossBus.clearPlugin(pluginId);
  regs.toastStore.dismissByPlugin(pluginId, keepToastErrors ? { keepErrors: true } : undefined);
}

export interface LoadPluginContext extends PluginResourceRegistries {
  readonly plugin: InstalledExternalPlugin;
  readonly activeProjectId: string | null;
  readonly pendingUnload: Promise<void> | undefined;
  readonly importModule: TrustedModuleImporter;
  readonly deactivateTimeoutMs: number;
  readonly nowMs: () => number;
  readonly loadedRealmDigests: Map<string, string>;
  readonly failedDigests: Map<string, string>;
  readonly clientMetrics: Map<string, ClientPluginMetrics>;
  readonly active: Map<string, ActiveTrustedPluginEntry>;
  readonly isStillDesired: (plugin: InstalledExternalPlugin) => boolean;
  readonly shouldTriggerReloadOnAbort: () => boolean;
  readonly requestReloadOrDefer: () => void;
  readonly clearDeferredCommandStubs: (pluginId: string) => void;
  readonly notifyStateChange: () => void;
  readonly sdkDeps: FrozenSdkFactoryDeps;
}

export async function runTrustedPluginLoad(ctx: LoadPluginContext): Promise<void> {
  const { plugin, activeProjectId } = ctx;
  const uiBundle = plugin.manifest.uiBundle;
  if (!uiBundle) return;

  if (ctx.pendingUnload) {
    await ctx.pendingUnload;
    if (!ctx.isStillDesired(plugin)) return;
  }

  const moduleUrl = buildTrustedAssetUrl(plugin, uiBundle, activeProjectId);
  const disposables = new PluginDisposableStore();
  const activationStartedAt = ctx.nowMs();
  try {
    const mod = await ctx.importModule(moduleUrl);
    ctx.loadedRealmDigests.set(plugin.id, plugin.packageDigest);

    if (!ctx.isStillDesired(plugin)) {
      cleanupTrustedPluginResources(ctx, plugin.id, disposables);
      if (ctx.shouldTriggerReloadOnAbort()) ctx.requestReloadOrDefer();
      return;
    }
    if (!mod || typeof mod.activate !== 'function') {
      throw new Error(`Trusted plugin "${plugin.id}" does not export activate(sdk).`);
    }

    const sdk = createFrozenPluginSdk(ctx.sdkDeps, plugin, disposables);
    const handle = await mod.activate(sdk);
    if (handle) disposables.add(handle);

    if (!ctx.isStillDesired(plugin)) {
      cleanupTrustedPluginResources(ctx, plugin.id, disposables);
      await runBoundedDeactivate(mod, ctx.deactivateTimeoutMs);
      if (ctx.shouldTriggerReloadOnAbort()) ctx.requestReloadOrDefer();
      return;
    }

    const rawDuration = ctx.nowMs() - activationStartedAt;
    const durationMs =
      Number.isFinite(rawDuration) && rawDuration >= 0 ? Math.round(rawDuration * 10) / 10 : 0;
    const prevMetrics = ctx.clientMetrics.get(plugin.id);
    const sameDigest = prevMetrics?.digest === plugin.packageDigest;
    ctx.clientMetrics.set(plugin.id, {
      digest: plugin.packageDigest,
      coldActivationMs: durationMs,
      activationCount: (sameDigest ? prevMetrics.activationCount : 0) + 1,
      lastError: null,
    });

    ctx.clearDeferredCommandStubs(plugin.id);
    setPluginContributedExtensions(
      plugin.id,
      plugin.manifest.trustLevel ?? 'sandboxed',
      plugin.manifest.contributes.editorExtensions,
    );
    ctx.active.set(plugin.id, {
      pluginId: plugin.id,
      digest: plugin.packageDigest,
      module: mod,
      disposables,
    });
    ctx.notifyStateChange();
  } catch (error) {
    ctx.failedDigests.set(plugin.id, plugin.packageDigest);
    const prevMetrics = ctx.clientMetrics.get(plugin.id);
    const sameDigest = prevMetrics?.digest === plugin.packageDigest;
    ctx.clientMetrics.set(plugin.id, {
      digest: plugin.packageDigest,
      coldActivationMs: sameDigest ? prevMetrics.coldActivationMs : null,
      activationCount: sameDigest ? prevMetrics.activationCount : 0,
      lastError: formatDiagnosticError(error),
    });
    ctx.clearDeferredCommandStubs(plugin.id);
    cleanupTrustedPluginResources(ctx, plugin.id, disposables, true);
    ctx.notifyStateChange();
    console.error(`[atelier-plugin] Failed to activate trusted plugin "${plugin.id}":`, error);
  }
}

export function runTrustedPluginUnload(params: {
  regs: PluginResourceRegistries;
  pluginId: string;
  active: Map<string, ActiveTrustedPluginEntry>;
  unloading: Map<string, Promise<void>>;
  deactivateTimeoutMs: number;
  clearDeferredCommandStubs: (pluginId: string) => void;
  demandedPluginIds: Set<string>;
  notifyStateChange: () => void;
}): Promise<void> {
  const { regs, pluginId } = params;
  params.clearDeferredCommandStubs(pluginId);
  params.demandedPluginIds.delete(pluginId);
  const existingUnload = params.unloading.get(pluginId);
  if (existingUnload) return existingUnload;

  removePluginContributedExtensions(pluginId);
  const entry = params.active.get(pluginId);
  if (!entry) return Promise.resolve();
  params.active.delete(pluginId);
  entry.disposables.dispose();
  params.notifyStateChange();
  cleanupTrustedPluginResources(regs, pluginId, entry.disposables);

  const task = runBoundedDeactivate(entry.module, params.deactivateTimeoutMs).finally(() => {
    if (params.unloading.get(pluginId) === task) params.unloading.delete(pluginId);
  });
  params.unloading.set(pluginId, task);
  return task;
}
