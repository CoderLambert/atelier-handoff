/**
 * @file 将工作区插件偏好、已安装外部插件列表、活跃项目与流式运行状态同步至 TrustedHostPluginLoader。
 * @implementation 监听 allowTrustedHostPlugins 与已启用 Tier 2 插件变化，触发按需 ESM 激活、停用清理及空闲后软刷新净空。
 * @updated 2026-12-22T05:55:00-08:00
 */
import { useEffect, useLayoutEffect } from 'react';
import type { InstalledExternalPlugin, PluginPreferences } from '@shared/plugins';
import { trustedPluginLoader } from './trusted-loader';

export interface UseTrustedHostPluginSyncOptions {
  readonly preferences: PluginPreferences;
  readonly installed: readonly InstalledExternalPlugin[];
  readonly isPluginEnabled: (pluginId: string, projectId?: string | null) => boolean;
  readonly activeProjectId: string | null;
  readonly isStreamingRun: boolean;
}

export function computeTrustedPluginSyncTargets(
  preferences: Pick<PluginPreferences, 'byProject'>,
  installed: readonly InstalledExternalPlugin[],
  isPluginEnabled: (pluginId: string, projectId?: string | null) => boolean,
  activeProjectId: string | null,
) {
  const projectIds = Object.keys(preferences.byProject);
  return installed
    .filter((plugin) => plugin.trustLevel === 'trusted-host' && Boolean(plugin.manifest.uiBundle))
    .map((plugin) => {
      const enabled = isPluginEnabled(plugin.id, activeProjectId);
      const enabledInAnyScope =
        enabled ||
        // Pass null explicitly: undefined triggers useWorkbenchPlugins' default (= activeProjectId).
        isPluginEnabled(plugin.id, null) ||
        projectIds.some((projectId) => isPluginEnabled(plugin.id, projectId));
      return {
        plugin,
        enabled,
        enabledInAnyScope,
      };
    });
}

export function useTrustedHostPluginSync({
  preferences,
  installed,
  isPluginEnabled,
  activeProjectId,
  isStreamingRun,
}: UseTrustedHostPluginSyncOptions): void {
  // Update activeProjectId in useLayoutEffect (before any child useEffect runs) so
  // plugin slots/surfaces switching projects never hit the previous project's worker.
  useLayoutEffect(() => {
    trustedPluginLoader.setActiveProjectId(activeProjectId);
  }, [activeProjectId]);

  const { allowTrustedHostPlugins, byProject } = preferences;

  useEffect(() => {
    const targets = computeTrustedPluginSyncTargets(
      { byProject },
      installed,
      isPluginEnabled,
      activeProjectId,
    );

    void trustedPluginLoader.sync({
      allowTrustedHostPlugins: Boolean(allowTrustedHostPlugins),
      targets,
      activeProjectId,
      isStreamingRun,
    });
  }, [
    allowTrustedHostPlugins,
    byProject,
    installed,
    isPluginEnabled,
    activeProjectId,
    isStreamingRun,
  ]);
}
