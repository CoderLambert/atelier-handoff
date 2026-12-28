/**
 * @file Tier 2 受信宿主插件的同步分类、域净空判定、延迟命令桩注册与诊断快照计算。
 * @implementation 将无状态/弱耦合的同步规划与诊断计算从 TrustedHostPluginLoader 中抽离，降低主加载器圈复杂度并便于单测复用。
 * @updated 2026-12-26T06:50:00-08:00
 */
import {
  checkAtelierEngineCompatibility,
  matchesPluginActivationEvent,
  shouldActivatePluginEagerly,
  type InstalledExternalPlugin,
  type PluginClientDiagnostics,
  type PluginClientInactiveReason,
  type PluginClientLifecycleState,
} from '@shared/plugins';
import {
  getDeferredCommandsForPlugin,
  PluginCommandUnavailableError,
  resolveDeferredCommandActivationEvent,
} from '../cross-plugin-bus';
import { isApprovedTrustedHost } from '../loader-helpers';
import type { TrustedPluginContributionRegistry } from '../slot-registry';
import type {
  ClientPluginMetrics,
  DeferredCommandDisposer,
  IncompatiblePluginInfo,
  TrustedLoaderRuntimeState,
  TrustedPluginSyncInput,
  TrustedPluginSyncTarget,
} from './types';

export interface SyncClassificationResult {
  readonly targetById: Map<string, TrustedPluginSyncTarget>;
  readonly desiredById: Map<string, InstalledExternalPlugin>;
  readonly incompatibleById: Map<string, IncompatiblePluginInfo>;
  readonly inactiveReasonById: Map<string, PluginClientInactiveReason>;
}

export function classifySyncTargets(
  input: TrustedPluginSyncInput,
  hostVersion: string,
): SyncClassificationResult {
  const targetById = new Map<string, TrustedPluginSyncTarget>();
  const desiredById = new Map<string, InstalledExternalPlugin>();
  const incompatibleById = new Map<string, IncompatiblePluginInfo>();
  const inactiveReasonById = new Map<string, PluginClientInactiveReason>();

  for (const target of input.targets) {
    targetById.set(target.plugin.id, target);
    if (!input.allowTrustedHostPlugins) {
      inactiveReasonById.set(target.plugin.id, 'policy-disabled');
      continue;
    }
    if (!target.plugin.manifest.uiBundle) {
      inactiveReasonById.set(target.plugin.id, 'missing-ui-bundle');
      continue;
    }
    if (!isApprovedTrustedHost(target.plugin)) {
      inactiveReasonById.set(target.plugin.id, 'unapproved-digest');
      continue;
    }
    if (!target.enabled) {
      inactiveReasonById.set(
        target.plugin.id,
        target.enabledInAnyScope ? 'disabled-in-project' : 'disabled',
      );
      continue;
    }
    const engineCompat = checkAtelierEngineCompatibility(
      hostVersion,
      target.plugin.manifest.engines?.atelier,
    );
    if (!engineCompat.compatible && target.plugin.manifest.engines?.atelier) {
      incompatibleById.set(target.plugin.id, {
        requiredRange: target.plugin.manifest.engines.atelier,
        hostVersion,
        reason: engineCompat.reason ?? '插件与当前 Atelier 宿主版本不兼容。',
      });
      continue;
    }
    desiredById.set(target.plugin.id, target.plugin);
  }

  return { targetById, desiredById, incompatibleById, inactiveReasonById };
}

export function shouldTriggerRealmEviction(params: {
  loadedRealmDigests: ReadonlyMap<string, string>;
  allowTrustedHostPlugins: boolean;
  targetById: ReadonlyMap<string, TrustedPluginSyncTarget>;
  prevEnabledById: ReadonlyMap<string, boolean>;
  prevEnabledInAnyScopeById: ReadonlyMap<string, boolean>;
  projectChanged: boolean;
}): boolean {
  if (params.loadedRealmDigests.size === 0) return false;
  if (!params.allowTrustedHostPlugins) return true;
  for (const [loadedId, loadedDigest] of params.loadedRealmDigests.entries()) {
    const currentTarget = params.targetById.get(loadedId);
    if (
      !currentTarget ||
      currentTarget.plugin.packageDigest !== loadedDigest ||
      !isApprovedTrustedHost(currentTarget.plugin)
    ) {
      return true;
    }
    const wasEnabled = params.prevEnabledById.get(loadedId) ?? false;
    const explicitlyDisabledInCurrentView =
      !params.projectChanged && wasEnabled && !currentTarget.enabled;
    const disabledEverywhere =
      currentTarget.enabledInAnyScope !== undefined &&
      (params.prevEnabledInAnyScopeById.get(loadedId) ?? wasEnabled) &&
      !currentTarget.enabledInAnyScope;
    if (explicitlyDisabledInCurrentView || disabledEverywhere) {
      return true;
    }
  }
  return false;
}

export function shouldLoadDesiredPlugin(params: {
  plugin: InstalledExternalPlugin;
  demandedPluginIds: ReadonlySet<string>;
  triggeredEvents: ReadonlySet<string>;
}): boolean {
  if (shouldActivatePluginEagerly(params.plugin.manifest.activationEvents)) return true;
  if (params.demandedPluginIds.has(params.plugin.id)) return true;
  for (const ev of params.triggeredEvents) {
    if (matchesPluginActivationEvent(params.plugin.manifest.activationEvents, ev)) {
      return true;
    }
  }
  return false;
}

export function reconcileDeferredCommandStubs(params: {
  latestDesiredById: ReadonlyMap<string, InstalledExternalPlugin>;
  activePluginIds: ReadonlySet<string>;
  deferredCommandDisposers: Map<string, DeferredCommandDisposer>;
  registry: TrustedPluginContributionRegistry;
  clearStubs: (pluginId: string) => void;
  activateByEvent: (event: string, pluginId: string) => Promise<boolean>;
}): void {
  for (const [pluginId, entry] of [...params.deferredCommandDisposers.entries()]) {
    const desired = params.latestDesiredById.get(pluginId);
    if (
      !desired ||
      params.activePluginIds.has(pluginId) ||
      entry.digest !== desired.packageDigest
    ) {
      params.clearStubs(pluginId);
    }
  }
  for (const plugin of params.latestDesiredById.values()) {
    if (params.activePluginIds.has(plugin.id)) continue;
    if (shouldActivatePluginEagerly(plugin.manifest.activationEvents)) continue;
    if (params.deferredCommandDisposers.has(plugin.id)) continue;
    const commands = getDeferredCommandsForPlugin(plugin, false);
    if (!commands.length) continue;
    const disposers: Array<() => void> = [];
    for (const cmd of commands) {
      const activationEvent =
        resolveDeferredCommandActivationEvent(plugin, cmd.id) ?? `onCommand:${cmd.id}`;
      const stubRun = async (args?: unknown): Promise<unknown> => {
        const activated = await params.activateByEvent(activationEvent, plugin.id);
        if (!activated) {
          throw new PluginCommandUnavailableError(
            `Plugin "${plugin.id}" could not activate for command "${cmd.id}".`,
          );
        }
        const realCmd = params.registry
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
        params.registry.registerCommand(plugin.id, {
          id: cmd.id,
          title: cmd.title,
          titleZh: cmd.titleZh,
          description: cmd.description,
          descriptionZh: cmd.descriptionZh,
          shortcut: cmd.shortcut,
          when: cmd.when,
          run: stubRun,
        }),
      );
    }
    params.deferredCommandDisposers.set(plugin.id, {
      digest: plugin.packageDigest,
      dispose: () => {
        for (const dispose of disposers) dispose();
      },
    });
  }
}

export function buildPluginClientDiagnostics(params: {
  pluginId: string;
  isActive: boolean;
  isInflight: boolean;
  isDeferred: boolean;
  syncedOnce: boolean;
  metrics: ClientPluginMetrics | undefined;
  incompatible: IncompatiblePluginInfo | undefined;
  desired: InstalledExternalPlugin | undefined;
  failedDigest: string | undefined;
  inactiveReason: PluginClientInactiveReason | undefined;
}): PluginClientDiagnostics {
  let state: PluginClientLifecycleState;
  if (params.isActive) {
    state = 'active';
  } else if (params.incompatible) {
    state = 'incompatible';
  } else if (params.desired && params.failedDigest === params.desired.packageDigest) {
    state = 'failed';
  } else if (params.isDeferred) {
    state = 'deferred';
  } else {
    state = 'inactive';
  }
  const inactiveReason: PluginClientInactiveReason | null =
    state === 'inactive'
      ? params.isInflight
        ? 'loading'
        : !params.syncedOnce
          ? 'not-synced'
          : (params.inactiveReason ?? null)
      : null;
  return {
    pluginId: params.pluginId,
    state,
    coldActivationMs: params.metrics?.coldActivationMs ?? null,
    activationCount: params.metrics?.activationCount ?? 0,
    lastError: params.metrics?.lastError ?? null,
    incompatibleReason: params.incompatible?.reason ?? null,
    inactiveReason,
  };
}

export function pruneStaleLoaderState(params: {
  desiredById: ReadonlyMap<string, InstalledExternalPlugin>;
  targetById: ReadonlyMap<string, TrustedPluginSyncTarget>;
  demandedPluginIds: Set<string>;
  failedDigests: Map<string, string>;
  clientMetrics: Map<string, ClientPluginMetrics>;
}): void {
  for (const id of [...params.demandedPluginIds]) {
    if (!params.desiredById.has(id)) params.demandedPluginIds.delete(id);
  }
  for (const [id, digest] of [...params.failedDigests.entries()]) {
    const desired = params.desiredById.get(id);
    if (!desired || desired.packageDigest !== digest) params.failedDigests.delete(id);
  }
  for (const [id, metrics] of [...params.clientMetrics.entries()]) {
    const target = params.targetById.get(id);
    if (!target || target.plugin.packageDigest !== metrics.digest) params.clientMetrics.delete(id);
  }
}

export function snapshotPrevEnabledFlags(
  targets: readonly TrustedPluginSyncTarget[],
  prevEnabledById: Map<string, boolean>,
  prevEnabledInAnyScopeById: Map<string, boolean>,
): void {
  prevEnabledById.clear();
  prevEnabledInAnyScopeById.clear();
  for (const target of targets) {
    prevEnabledById.set(target.plugin.id, target.enabled);
    if (target.enabledInAnyScope !== undefined) {
      prevEnabledInAnyScopeById.set(target.plugin.id, target.enabledInAnyScope);
    }
  }
}

export function canLoadDesiredPluginNow(
  plugin: InstalledExternalPlugin,
  s: TrustedLoaderRuntimeState,
): boolean {
  return (
    s.latestAllowTrustedHostPlugins &&
    !s.pendingReload &&
    !s.reloadTriggered &&
    !s.active.has(plugin.id) &&
    !s.inflight.has(plugin.id) &&
    s.failedDigests.get(plugin.id) !== plugin.packageDigest &&
    shouldLoadDesiredPlugin({
      plugin,
      demandedPluginIds: s.demandedPluginIds,
      triggeredEvents: s.triggeredEvents,
    })
  );
}

export function collectDiagnosticsPluginIds(s: TrustedLoaderRuntimeState): string[] {
  return [
    ...new Set([
      ...s.active.keys(),
      ...s.latestDesiredById.keys(),
      ...s.incompatibleById.keys(),
      ...s.failedDigests.keys(),
      ...s.clientMetrics.keys(),
    ]),
  ].sort();
}

export function hasDeferredPluginForEvent(s: TrustedLoaderRuntimeState, event: string): boolean {
  if (!s.latestAllowTrustedHostPlugins || s.pendingReload || s.reloadTriggered) return false;
  for (const desired of s.latestDesiredById.values()) {
    if (s.active.has(desired.id) || s.inflight.has(desired.id)) continue;
    if (s.failedDigests.get(desired.id) === desired.packageDigest) continue;
    if (shouldActivatePluginEagerly(desired.manifest.activationEvents)) continue;
    if (matchesPluginActivationEvent(desired.manifest.activationEvents, event)) return true;
  }
  return false;
}
