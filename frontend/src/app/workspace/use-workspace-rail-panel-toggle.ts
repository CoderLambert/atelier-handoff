/**
 * @file 处理工作区左侧活动栏触发右栏面板的切换与打开逻辑。
 * @implementation 统一分派内置面板（Git/终端/浏览器/侧聊/定时任务/计划）与已安装外部插件面板。
 * @updated 2026-12-27T02:40:00-06:00
 */
import { useCallback } from 'react';
import type { WorkbenchPanelId } from '@shared/actions';
import type { Project } from '@shared/types';
import type { GitPanelRequest } from '../panels/git-board-request';
import { BUILTIN_PANEL_IDS } from '../panels/registry';

export function useWorkspaceRailPanelToggle({
  gitBoard,
  project,
  projects,
  installedPluginIds,
  toggleRight,
  showGit,
  openTerminal,
  toggleTerminal,
  openBrowser,
  toggleBrowser,
  openPanel,
  openExternalPlugin,
  toggleExternalPlugin,
}: {
  gitBoard?: GitPanelRequest;
  project?: Project;
  projects?: readonly Project[];
  installedPluginIds: readonly string[];
  toggleRight: () => void;
  showGit: (fallback?: Project, projects?: readonly Project[]) => Project | undefined;
  openTerminal: () => void;
  toggleTerminal: () => void;
  openBrowser: () => void;
  toggleBrowser: () => void;
  openPanel: (
    panelId: WorkbenchPanelId,
    options?: { fallbackProject?: Project; projects?: readonly Project[] },
  ) => { projectId?: string };
  openExternalPlugin: (pluginId: string) => void;
  toggleExternalPlugin: (pluginId: string) => void;
}) {
  return useCallback(
    (panelId: string, mode: 'toggle' | 'open' = 'toggle') => {
      if (panelId === BUILTIN_PANEL_IDS.git) {
        if (mode === 'toggle' && gitBoard) toggleRight();
        else showGit(project, projects);
        return;
      }
      if (panelId === BUILTIN_PANEL_IDS.terminal) {
        if (mode === 'open') openTerminal();
        else toggleTerminal();
        return;
      }
      if (panelId === BUILTIN_PANEL_IDS.browser) {
        if (mode === 'open') openBrowser();
        else toggleBrowser();
        return;
      }
      if (
        panelId === BUILTIN_PANEL_IDS.sideChat ||
        panelId === BUILTIN_PANEL_IDS.schedule ||
        panelId === BUILTIN_PANEL_IDS.plan
      ) {
        openPanel(panelId, { fallbackProject: project, projects });
        return;
      }
      if (installedPluginIds.includes(panelId)) {
        if (mode === 'open') openExternalPlugin(panelId);
        else toggleExternalPlugin(panelId);
      }
    },
    [
      gitBoard,
      installedPluginIds,
      openBrowser,
      openExternalPlugin,
      openPanel,
      openTerminal,
      project,
      projects,
      showGit,
      toggleBrowser,
      toggleExternalPlugin,
      toggleRight,
      toggleTerminal,
    ],
  );
}
