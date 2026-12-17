/**
 * @file 提供工作台插件状态、按项目启用判定、三段式左栏导航与单飞开关操作的 React Hook。
 * @implementation 结合 Bootstrap 快照、usePluginSettings 查询与 PluginLifecycleController，驱动 ActivityRail、设置页与面板门控实时联动。
 * @updated 2026-12-17T22:05:00+08:00
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import {
  defaultPluginPreferences,
  findPluginManifest,
  isPluginEnabled as evaluatePluginEnabled,
  toRuntimePluginManifest,
  type PluginPreferencePatch,
} from '@shared/plugins';
import type { Bootstrap } from '@/api/types';
import { usePluginSettings } from '@/use-query/plugins/use-plugin-settings';
import { useUpdatePluginPreference } from '@/use-query/plugins/use-update-plugin-preference';
import { defaultPluginLifecycleController } from './lifecycle';
import {
  builtinPluginAdapters,
  deriveRailPluginGroups,
  detectPluginEnvironment,
  resolveWorkbenchPlugins,
} from './registry';

export function useWorkbenchPlugins(options?: {
  bootstrap?: Bootstrap;
  activeProjectId?: string | null;
}) {
  const bootstrapData = options?.bootstrap;
  const activeProjectId = options?.activeProjectId;

  const settingsQuery = usePluginSettings(
    bootstrapData
      ? {
          preferences: bootstrapData.pluginPreferences,
          installed: bootstrapData.installedPlugins,
        }
      : undefined,
  );
  const updateMutation = useUpdatePluginPreference();

  // Subscribe to lifecycle controller transitions & activation changes
  const controllerTick = useSyncExternalStore(
    defaultPluginLifecycleController.subscribe,
    defaultPluginLifecycleController.getVersion,
    defaultPluginLifecycleController.getVersion,
  );

  const preferences =
    settingsQuery.data?.preferences ?? bootstrapData?.pluginPreferences ?? defaultPluginPreferences;
  const installed = useMemo(
    () => settingsQuery.data?.installed ?? bootstrapData?.installedPlugins ?? [],
    [bootstrapData?.installedPlugins, settingsQuery.data?.installed],
  );
  const externalManifests = useMemo(() => installed.map(toRuntimePluginManifest), [installed]);

  const environment = useMemo(() => detectPluginEnvironment(bootstrapData), [bootstrapData]);

  const plugins = useMemo(() => {
    void controllerTick;
    return resolveWorkbenchPlugins({
      preferences,
      installed,
      activeProjectId,
      environment,
      getLifecycle: (id, enabled) => defaultPluginLifecycleController.getLifecycle(id, enabled),
    });
  }, [activeProjectId, controllerTick, environment, installed, preferences]);

  const railGroups = useMemo(() => deriveRailPluginGroups(plugins), [plugins]);

  const isPluginEnabled = useCallback(
    (pluginId: string, projectId: string | null | undefined = activeProjectId): boolean => {
      const manifest = findPluginManifest(pluginId, externalManifests);
      if (!manifest) return false;
      return evaluatePluginEnabled(manifest, preferences, projectId);
    },
    [activeProjectId, externalManifests, preferences],
  );

  const updatePluginPreference = useCallback(
    async (patch: PluginPreferencePatch) =>
      defaultPluginLifecycleController.runSingleFlight(patch.pluginId, async () => {
        const result = await updateMutation.mutateAsync(patch);
        const manifest = findPluginManifest(patch.pluginId, externalManifests);
        const stillEnabled = manifest
          ? evaluatePluginEnabled(manifest, result.preferences, patch.projectId)
          : patch.enabled !== false;
        if (!stillEnabled) {
          if (!patch.projectId) {
            defaultPluginLifecycleController.deactivate(patch.pluginId);
          }
          const adapter =
            builtinPluginAdapters[patch.pluginId as keyof typeof builtinPluginAdapters];
          adapter?.onClientDisabled?.({ projectId: patch.projectId });
        }
        return result;
      }),
    [externalManifests, updateMutation],
  );

  return {
    plugins,
    preferences,
    installed,
    environment,
    railGroups,
    isPluginEnabled,
    isPluginPending: (pluginId: string) => defaultPluginLifecycleController.isPending(pluginId),
    updatePluginPreference,
    isUpdating: updateMutation.isPending,
    updateError: updateMutation.error,
  };
}
