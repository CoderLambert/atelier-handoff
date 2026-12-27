/**
 * @file 监听工作台插件启用态变化并执行路由与右侧面板实时回退。
 * @implementation 当当前路由或已打开的右侧面板依赖的插件在运行时被禁用时，自动以 replace 方式回退到可用主视图、关闭受影响面板并在焦点位于面板内时恢复主区域焦点，同时提供统一的工作区活跃项目推导函数。
 * @updated 2026-12-17T22:55:00+08:00
 */
import { useEffect, type RefObject } from 'react';
import { resolveEnabledWorkspaceFallbackPath, type PluginManifest } from '@shared/plugins';
import { HOST_PLUGIN_IDS } from '../panels/registry';

export function resolveWorkspaceActiveProjectId(input: {
  snapshotProjectId?: string | null;
  draftProjectId?: string | null;
  sessionProjectId?: string | null;
  contextProjectId?: string | null;
  fallbackProjectId?: string | null;
}): string | undefined {
  return (
    input.snapshotProjectId ??
    input.draftProjectId ??
    input.sessionProjectId ??
    input.contextProjectId ??
    input.fallbackProjectId ??
    undefined
  );
}

interface PluginFallbackGuardOptions {
  ready: boolean;
  pathname: string;
  sessionId?: string;
  fallbackSessionId?: string;
  plugins: readonly { manifest: PluginManifest }[];
  isPluginEnabled: (pluginId: string, projectId?: string | null) => boolean;
  replaceSession: (sessionId?: string) => void;
  mainRef: RefObject<HTMLElement | null>;
  hasGitBoard: boolean;
  gitProjectId?: string;
  scheduleProjectId?: string;
  hasPlanPanel: boolean;
  externalPluginId?: string;
  externalPluginProjectId?: string;
  clearGit: () => void;
  clearSchedule: () => void;
  clearPlan: () => void;
  clearExternalPlugin: () => void;
}

export function usePluginFallbackGuard({
  ready,
  pathname,
  sessionId,
  fallbackSessionId,
  plugins,
  isPluginEnabled,
  replaceSession,
  mainRef,
  hasGitBoard,
  gitProjectId,
  scheduleProjectId,
  hasPlanPanel,
  externalPluginId,
  externalPluginProjectId,
  clearGit,
  clearSchedule,
  clearPlan,
  clearExternalPlugin,
}: PluginFallbackGuardOptions) {
  useEffect(() => {
    if (!ready) return;
    const manifests = plugins.map((item) => item.manifest);
    const fallback = resolveEnabledWorkspaceFallbackPath(pathname, isPluginEnabled, manifests);
    if (fallback && fallback !== pathname) {
      if (fallback === '/sessions') replaceSession(fallbackSessionId);
      else replaceSession(sessionId);
      mainRef.current?.focus({ preventScroll: true });
    }
    let closedPanel = false;
    if (hasGitBoard && !isPluginEnabled(HOST_PLUGIN_IDS.git, gitProjectId)) {
      clearGit();
      closedPanel = true;
    }
    if (scheduleProjectId && !isPluginEnabled(HOST_PLUGIN_IDS.schedules, scheduleProjectId)) {
      clearSchedule();
      closedPanel = true;
    }
    if (hasPlanPanel && !isPluginEnabled(HOST_PLUGIN_IDS.plan)) {
      clearPlan();
      closedPanel = true;
    }
    if (externalPluginId && !isPluginEnabled(externalPluginId, externalPluginProjectId)) {
      clearExternalPlugin();
      closedPanel = true;
    }
    const active = closedPanel ? document.activeElement : null;
    if (
      closedPanel &&
      (!active || active === document.body || active.closest('.right-panel, [data-right-panel]'))
    ) {
      mainRef.current?.focus({ preventScroll: true });
    }
  }, [
    clearExternalPlugin,
    clearGit,
    clearPlan,
    clearSchedule,
    externalPluginId,
    externalPluginProjectId,
    fallbackSessionId,
    gitProjectId,
    hasGitBoard,
    hasPlanPanel,
    isPluginEnabled,
    mainRef,
    pathname,
    plugins,
    ready,
    replaceSession,
    scheduleProjectId,
    sessionId,
  ]);
}
