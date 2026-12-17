/**
 * @file 将工作区插件偏好、已安装外部插件列表、活跃项目与流式运行状态同步至 TrustedHostPluginLoader。
 * @implementation 监听 allowTrustedHostPlugins 与已启用 Tier 2 插件变化，触发按需 ESM 激活、停用清理及空闲后软刷新净空。
 * @updated 2026-12-17T21:50:00+08:00
 */
import { useEffect } from 'react';
import type { InstalledExternalPlugin, PluginPreferences } from '@shared/plugins';
import { trustedPluginLoader } from './trusted-loader';

export interface UseTrustedHostPluginSyncOptions {
  readonly preferences: PluginPreferences;
  readonly installed: readonly InstalledExternalPlugin[];
  readonly isPluginEnabled: (pluginId: string, projectId?: string | null) => boolean;
  readonly activeProjectId: string | null;
  readonly isStreamingRun: boolean;
}

export function useTrustedHostPluginSync({
  preferences,
  installed,
  isPluginEnabled,
  activeProjectId,
  isStreamingRun,
}: UseTrustedHostPluginSyncOptions): void {
  useEffect(() => {
    const projectIds = Object.keys(preferences.byProject);
    const targets = installed
      .filter((plugin) => plugin.trustLevel === 'trusted-host' && Boolean(plugin.manifest.uiBundle))
      .map((plugin) => {
        const enabled = isPluginEnabled(plugin.id, activeProjectId);
        const enabledInAnyScope =
          enabled ||
          isPluginEnabled(plugin.id, undefined) ||
          projectIds.some((projectId) => isPluginEnabled(plugin.id, projectId));
        return {
          plugin,
          enabled,
          enabledInAnyScope,
        };
      });

    void trustedPluginLoader.sync({
      allowTrustedHostPlugins: Boolean(preferences.allowTrustedHostPlugins),
      targets,
      activeProjectId,
      isStreamingRun,
    });
  }, [
    preferences.allowTrustedHostPlugins,
    preferences.global,
    preferences.byProject,
    installed,
    isPluginEnabled,
    activeProjectId,
    isStreamingRun,
  ]);
}
