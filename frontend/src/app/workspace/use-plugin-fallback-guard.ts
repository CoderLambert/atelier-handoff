/**
 * @file 监听工作台插件启用态变化并执行路由与右侧面板实时回退。
 * @implementation 当当前路由或已打开的右侧面板依赖的插件在运行时被禁用时，自动回退到可用主视图、关闭受影响面板并在焦点位于面板内时恢复主区域焦点。
 * @updated 2026-12-17T22:20:00+08:00
 */
import { useEffect, type RefObject } from 'react';
import { resolveEnabledWorkspaceFallbackPath, type PluginManifest } from '@shared/plugins';

interface PluginFallbackGuardOptions {
  ready: boolean;
  pathname: string;
  sessionId?: string;
  plugins: readonly { manifest: PluginManifest }[];
  isPluginEnabled: (pluginId: string, projectId?: string | null) => boolean;
  openView: (view: 'chat') => void;
  replaceSession: (sessionId?: string) => void;
  mainRef: RefObject<HTMLElement | null>;
  hasGitBoard: boolean;
  gitProjectId?: string;
  scheduleProjectId?: string;
  hasPlanPanel: boolean;
  clearGit: () => void;
  clearSchedule: () => void;
  clearPlan: () => void;
}

export function usePluginFallbackGuard({
  ready,
  pathname,
  sessionId,
  plugins,
  isPluginEnabled,
  openView,
  replaceSession,
  mainRef,
  hasGitBoard,
  gitProjectId,
  scheduleProjectId,
  hasPlanPanel,
  clearGit,
  clearSchedule,
  clearPlan,
}: PluginFallbackGuardOptions) {
  useEffect(() => {
    if (!ready) return;
    const manifests = plugins.map((item) => item.manifest);
    const fallback = resolveEnabledWorkspaceFallbackPath(pathname, isPluginEnabled, manifests);
    if (fallback && fallback !== pathname) {
      if (fallback === '/sessions') openView('chat');
      else replaceSession(sessionId);
      mainRef.current?.focus({ preventScroll: true });
    }
    let closedPanel = false;
    if (hasGitBoard && !isPluginEnabled('atelier.git', gitProjectId)) {
      clearGit();
      closedPanel = true;
    }
    if (scheduleProjectId && !isPluginEnabled('atelier.schedules', scheduleProjectId)) {
      clearSchedule();
      closedPanel = true;
    }
    if (hasPlanPanel && !isPluginEnabled('atelier.plan')) {
      clearPlan();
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
    clearGit,
    clearPlan,
    clearSchedule,
    gitProjectId,
    hasGitBoard,
    hasPlanPanel,
    isPluginEnabled,
    mainRef,
    openView,
    pathname,
    plugins,
    ready,
    replaceSession,
    scheduleProjectId,
    sessionId,
  ]);
}
