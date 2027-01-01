/**
 * @file 为活动栏和快捷键投射同一组面板操作。
 * @implementation 只传递现有控制器及导航回调，不创建第二份面板状态。
 * @updated 2027-01-01T16:48:00+08:00
 */
import type { useWorkspacePanel } from '../panels/use-workspace-panel';
import type { useWorkspaceNavigation } from './use-navigation';
export function workspacePanelBindings(
  panel: ReturnType<typeof useWorkspacePanel>,
  nav: ReturnType<typeof useWorkspaceNavigation>,
) {
  const { gitBusy, openBrowser } = panel;
  return {
    rail: {
      toggleRight: panel.toggleRight,
      showGit: panel.showGit,
      openTerminal: panel.openTerminal,
      toggleTerminal: panel.toggleTerminal,
      openBrowser,
      toggleBrowser: panel.toggleBrowser,
      openPanel: panel.openPanel,
      openExternalPlugin: panel.openExternalPlugin,
      toggleExternalPlugin: panel.toggleExternalPlugin,
    },
    shortcuts: {
      activePanel: panel.activePanel,
      rightCollapsed: panel.rightCollapsed,
      fullWindow: panel.fullWindow,
      canDock: panel.canDock,
      gitBusy,
      terminalLoading: panel.terminalLoading,
      toggleRight: panel.toggleRight,
      toggleExpanded: panel.toggleExpanded,
      collapseRight: panel.collapseRight,
      toggleQuickActions: panel.toggleQuickActions,
      openTerminal: panel.openTerminal,
      openBrowser,
      openView: nav.openView,
      openSettingsSection: nav.openSettingsSection,
      openDraft: nav.openDraft,
    },
  };
}
