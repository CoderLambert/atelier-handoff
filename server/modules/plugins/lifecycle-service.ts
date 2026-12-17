/**
 * @file 实现服务端主导的工作台插件生命周期与偏好协调器（PluginLifecycleService）。
 * @implementation 统一编排核心模块锁定校验、Tier 2 受信宿主总开关与运行态熔断、停用前置确认/忙态守卫、SQLite 原子增量 PATCH、SSE 广播及跨进程资源回收回调。
 * @updated 2026-12-17T03:55:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import {
  allBuiltinPluginManifests,
  applyPluginPreferencePatch,
  isPluginEnabled,
  toRuntimePluginManifest,
  type PluginManifest,
  type PluginPreferencePatch,
  type PluginTrustPolicyPatch,
} from '#shared/plugins/index.js';
import type {
  PluginLifecycleHooks,
  PluginLifecycleRepositoryPort,
  PluginLifecycleService,
  PluginPreferenceUpdateResult,
  PluginTrustPolicyUpdateResult,
} from './types.js';

const DIGEST_64_HEX = /^[a-f0-9]{64}$/u;

export interface CreatePluginLifecycleOptions {
  repo: PluginLifecycleRepositoryPort;
  transaction<T>(work: () => T): T;
  emitEvent(runId: string, sessionId: string, type: string, payload: Record<string, unknown>): void;
}

export function createPluginLifecycleService(
  options: CreatePluginLifecycleOptions,
): PluginLifecycleService {
  const { repo, transaction, emitEvent } = options;
  const hooksByPlugin = new Map<string, Set<PluginLifecycleHooks>>();
  const killSwitchHandlers = new Set<() => Promise<void> | void>();
  const inflightByPlugin = new Map<string, Promise<unknown>>();

  function allManifests(): PluginManifest[] {
    const external = repo.listInstalled().map(toRuntimePluginManifest);
    return [...allBuiltinPluginManifests, ...external];
  }

  function findManifest(pluginId: string): PluginManifest | undefined {
    return allManifests().find((item) => item.id === pluginId);
  }

  function isEnabled(pluginId: string, projectId?: string | null): boolean {
    const manifest = findManifest(pluginId);
    if (!manifest) return false;
    const prefs = repo.readPreferences();
    if (manifest.trustLevel === 'trusted-host') {
      if (!prefs.allowTrustedHostPlugins) return false;
      const installed = repo.getInstalled(pluginId);
      if (
        !installed ||
        installed.trustLevel !== 'trusted-host' ||
        !DIGEST_64_HEX.test(installed.packageDigest) ||
        installed.trustedApprovedDigest !== installed.packageDigest
      ) {
        return false;
      }
    }
    return isPluginEnabled(manifest, prefs, projectId);
  }

  function registerHooks(pluginId: string, hooks: PluginLifecycleHooks): () => void {
    let bucket = hooksByPlugin.get(pluginId);
    if (!bucket) {
      bucket = new Set();
      hooksByPlugin.set(pluginId, bucket);
    }
    bucket.add(hooks);
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      bucket?.delete(hooks);
      if (bucket && bucket.size === 0 && hooksByPlugin.get(pluginId) === bucket) {
        hooksByPlugin.delete(pluginId);
      }
    };
  }

  function registerTrustedHostKillSwitch(handler: () => Promise<void> | void): () => void {
    killSwitchHandlers.add(handler);
    return () => {
      killSwitchHandlers.delete(handler);
    };
  }

  async function withPluginLock<T>(pluginId: string, task: () => Promise<T>): Promise<T> {
    const previous = inflightByPlugin.get(pluginId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    inflightByPlugin.set(pluginId, next);
    try {
      return await next;
    } finally {
      if (inflightByPlugin.get(pluginId) === next) {
        inflightByPlugin.delete(pluginId);
      }
    }
  }

  async function assertCanDisable(
    pluginId: string,
    opts: { projectId?: string; confirm?: boolean } = {},
  ): Promise<void> {
    const registeredHooks = [...(hooksByPlugin.get(pluginId) ?? [])];
    const nextPreferences = repo.readPreferences();
    const shouldAffectProject = (targetProjectId: string) =>
      opts.projectId ? targetProjectId === opts.projectId : true;
    for (const hook of registeredHooks) {
      if (!hook.checkDisable) continue;
      const decision = await hook.checkDisable({
        projectId: opts.projectId,
        confirm: opts.confirm,
        nextPreferences,
        shouldAffectProject,
      });
      if (!decision.allowed) {
        throw new AppError(decision.code, decision.message, 409, false, {
          pluginId,
          ...(decision.activeCount !== undefined ? { activeCount: decision.activeCount } : {}),
        });
      }
    }
  }

  async function updatePreference(
    patch: PluginPreferencePatch,
  ): Promise<PluginPreferenceUpdateResult> {
    return withPluginLock(patch.pluginId, async () => {
      const manifest = findManifest(patch.pluginId);
      if (!manifest) {
        throw new AppError('PLUGIN_NOT_FOUND', `未找到插件「${patch.pluginId}」。`, 404);
      }
      if (!manifest.toggleable) {
        throw new AppError('CORE_PLUGIN_LOCKED', '核心工作台模块常驻启用，不支持停用。', 403);
      }

      const beforePrefs = repo.readPreferences();
      if (manifest.trustLevel === 'trusted-host' && patch.enabled === true) {
        if (!beforePrefs.allowTrustedHostPlugins) {
          throw new AppError(
            'PLUGIN_TRUST_REQUIRED',
            '请先在设置中开启「允许受信宿主扩展（Trusted Host）」总开关，再启用该插件。',
            403,
          );
        }
        const installedRecord =
          repo.getInstalledRecord?.(patch.pluginId) ?? repo.getInstalled(patch.pluginId);
        if (
          !installedRecord ||
          !DIGEST_64_HEX.test(installedRecord.packageDigest) ||
          installedRecord.trustedApprovedDigest !== installedRecord.packageDigest
        ) {
          throw new AppError(
            'PLUGIN_TRUST_REQUIRED',
            `插件「${patch.pluginId}」未完成受信宿主摘要审批，请重新安装或确认授权后再启用。`,
            403,
          );
        }
      }

      const wasEnabled = isPluginEnabled(manifest, beforePrefs, patch.projectId);
      const previewPrefs = applyPluginPreferencePatch(beforePrefs, patch);
      const willBeEnabled = isPluginEnabled(manifest, previewPrefs, patch.projectId);

      const isDisabling = patch.projectId
        ? wasEnabled && !willBeEnabled
        : patch.enabled === false &&
          (wasEnabled ||
            Object.keys(beforePrefs.byProject).some(
              (pid) =>
                isPluginEnabled(manifest, beforePrefs, pid) &&
                !isPluginEnabled(manifest, previewPrefs, pid),
            ));

      const makeShouldAffectProject =
        (prevPrefs: typeof beforePrefs, nextPrefs: typeof previewPrefs) =>
        (targetProjectId: string): boolean => {
          if (patch.projectId) return targetProjectId === patch.projectId;
          return (
            isPluginEnabled(manifest, prevPrefs, targetProjectId) &&
            !isPluginEnabled(manifest, nextPrefs, targetProjectId)
          );
        };

      const registeredHooks = [...(hooksByPlugin.get(patch.pluginId) ?? [])];
      if (isDisabling) {
        const shouldAffectProject = makeShouldAffectProject(beforePrefs, previewPrefs);
        for (const hook of registeredHooks) {
          if (!hook.checkDisable) continue;
          const decision = await hook.checkDisable({
            projectId: patch.projectId,
            confirm: patch.confirm,
            nextPreferences: previewPrefs,
            shouldAffectProject,
          });
          if (!decision.allowed) {
            throw new AppError(decision.code, decision.message, 409, false, {
              pluginId: patch.pluginId,
              ...(decision.activeCount !== undefined ? { activeCount: decision.activeCount } : {}),
            });
          }
        }
      }

      let previousCommitted = beforePrefs;
      const saved = transaction(() => {
        const latest = repo.readPreferences();
        previousCommitted = latest;
        const merged = applyPluginPreferencePatch(latest, patch);
        const persisted = repo.savePreferences(merged);
        emitEvent(`plugin-pref-${randomUUID()}`, '', 'settings.plugins.updated', {
          pluginId: patch.pluginId,
          enabled: patch.enabled,
          projectId: patch.projectId ?? null,
          preferences: persisted,
        });
        return persisted;
      });

      for (const hook of registeredHooks) {
        await hook.onPreferenceChanged?.({
          projectId: patch.projectId,
          nextPreferences: saved,
        });
      }

      if (isDisabling) {
        const shouldAffectProject = makeShouldAffectProject(previousCommitted, saved);
        for (const hook of registeredHooks) {
          await hook.onDisabled?.({
            projectId: patch.projectId,
            nextPreferences: saved,
            shouldAffectProject,
          });
        }
      }

      return {
        preferences: saved,
        pluginId: patch.pluginId,
        enabled: patch.enabled,
        projectId: patch.projectId ?? null,
      };
    });
  }

  async function notifyPluginDisabled(pluginId: string, projectId?: string): Promise<void> {
    const registeredHooks = [...(hooksByPlugin.get(pluginId) ?? [])];
    const nextPreferences = repo.readPreferences();
    for (const hook of registeredHooks) {
      try {
        await hook.onDisabled?.({
          projectId,
          nextPreferences,
          shouldAffectProject: (targetProjectId) =>
            projectId ? targetProjectId === projectId : true,
        });
      } catch {
        // Isolate per-hook errors so remaining cleanup hooks on the same plugin still run.
      }
    }
  }

  async function updateTrustPolicy(
    patch: PluginTrustPolicyPatch,
  ): Promise<PluginTrustPolicyUpdateResult> {
    return withPluginLock('__trusted_host_policy__', async () => {
      const before = repo.readPreferences();
      const turningOff = Boolean(before.allowTrustedHostPlugins && !patch.allowTrustedHostPlugins);
      const trustedPlugins = repo
        .listInstalled()
        .filter((item) => item.trustLevel === 'trusted-host')
        .map((item) => item.id);

      const saved = transaction(() => {
        const latest = repo.readPreferences();
        const persisted = repo.savePreferences({
          ...latest,
          allowTrustedHostPlugins: patch.allowTrustedHostPlugins,
        });
        emitEvent(`plugin-trust-${randomUUID()}`, '', 'settings.plugins.updated', {
          allowTrustedHostPlugins: persisted.allowTrustedHostPlugins,
          killSwitchTriggered: turningOff,
          preferences: persisted,
        });
        return persisted;
      });

      if (turningOff) {
        for (const pluginId of trustedPlugins) {
          try {
            await notifyPluginDisabled(pluginId);
          } catch {
            // Isolate per-plugin hook errors so remaining plugins and kill-switch handlers still run.
          }
        }
        for (const handler of [...killSwitchHandlers]) {
          try {
            await handler();
          } catch {
            // Isolate kill-switch handler errors so every cleanup callback runs.
          }
        }
      }

      return {
        preferences: saved,
        allowTrustedHostPlugins: saved.allowTrustedHostPlugins === true,
        killSwitchTriggered: turningOff,
        disabledTrustedPlugins: turningOff ? trustedPlugins : [],
      };
    });
  }

  return {
    readPreferences: () => repo.readPreferences(),
    listInstalled: () => repo.listInstalled(),
    getInstalled: (id) => repo.getInstalled(id),
    getInstalledRecord: (id) => repo.getInstalledRecord?.(id),
    allManifests,
    findManifest,
    isEnabled,
    registerHooks,
    registerTrustedHostKillSwitch,
    assertCanDisable,
    notifyPluginDisabled,
    updatePreference,
    updateTrustPolicy,
  };
}
