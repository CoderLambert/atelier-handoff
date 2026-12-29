/**
 * @file 组装工作台 ShortcutHost 所需的全局命令表、Vim Leader 导航状态与上下文键。
 * @implementation 聚合 useWorkspaceShortcuts 与 useLeaderNavigation，向 Workspace 返回可直接透传的 ShortcutHost 属性及 Rail KeyTips 索引。
 * @updated 2026-12-29T23:14:00+08:00
 */
import { useRouter } from '@tanstack/react-router';
import type { Project, Session } from '@shared/types';
import type { ResolvedRailKeyTip, ShortcutHostProps } from '@features/shortcuts';
import type { ActivityRailPluginGroups } from '../plugins';
import type { View } from '../store';
import type { SettingsSection } from '../types';
import { useLeaderNavigation } from './use-leader-navigation';
import { useWorkspaceShortcuts } from './use-shortcuts';

export interface UseWorkspaceShortcutHostInput {
  sessions: readonly Session[];
  projects: readonly Project[];
  sessionId?: string;
  workspaceLastSession?: string | null;
  project?: Project;
  hasSnapshot: boolean;
  showLeft: boolean;
  view: View;
  pathname: string;
  drawer?: 'navigation' | 'details';
  activePanel?: string;
  rightCollapsed: boolean;
  fullWindow: boolean;
  canDock: boolean;
  gitBusy: boolean;
  terminalLoading: boolean;
  canFocusComposer: boolean;
  railGroups: ActivityRailPluginGroups;
  contextInstanceKey?: string;
  toggleLeft: () => void;
  closeDrawer: () => void;
  openDrawer: (next: 'navigation' | 'details') => void;
  toggleRight: () => void;
  toggleExpanded: () => void;
  collapseRight: (focus?: boolean) => void;
  toggleQuickActions: () => void;
  openSwitcher: () => void;
  openShortcutSession: (id: string) => void;
  showGit: () => void;
  openTerminal: () => void;
  openBrowser: () => void;
  focusComposer: () => void;
  openView: (view: View) => void;
  openSettingsSection: (section: SettingsSection) => void;
  openDraft: (projectId: string) => Promise<void> | void;
  onToggleRailRightPanel: (panelId: string, mode?: 'toggle' | 'open') => void;
  isPluginEnabled: (pluginId: string) => boolean;
}

export interface WorkspaceShortcutHostBinding {
  shortcutHostProps: ShortcutHostProps;
  railKeyTipsById: ReadonlyMap<string, ResolvedRailKeyTip>;
}

export function useWorkspaceShortcutHost({
  sessions,
  projects,
  sessionId,
  workspaceLastSession,
  project,
  hasSnapshot,
  showLeft,
  view,
  pathname,
  drawer,
  activePanel,
  rightCollapsed,
  fullWindow,
  canDock,
  gitBusy,
  terminalLoading,
  canFocusComposer,
  railGroups,
  contextInstanceKey,
  toggleLeft,
  closeDrawer,
  openDrawer,
  toggleRight,
  toggleExpanded,
  collapseRight,
  toggleQuickActions,
  openSwitcher,
  openShortcutSession,
  showGit,
  openTerminal,
  openBrowser,
  focusComposer,
  openView,
  openSettingsSection,
  openDraft,
  onToggleRailRightPanel,
  isPluginEnabled,
}: UseWorkspaceShortcutHostInput): WorkspaceShortcutHostBinding {
  const router = useRouter();
  const shortcutCommands = useWorkspaceShortcuts({
    sessions,
    sessionId,
    project,
    hasSnapshot,
    showLeft,
    canToggleLeft: view === 'chat',
    drawer,
    activePanel,
    isTicketsMode: pathname === '/tickets',
    hasProjects: Boolean(projects.length),
    fullWindow,
    canDock,
    gitBusy,
    terminalLoading,
    canFocusComposer,
    toggleLeft,
    closeDrawer,
    openDrawer,
    toggleRight,
    toggleExpanded,
    closePanel: () => collapseRight(),
    collapseRight,
    toggleQuickActions,
    openSwitcher,
    openShortcutSession,
    showGit,
    openTerminal,
    openBrowser,
    focusComposer,
    openShortcutSettings: () => openSettingsSection('shortcuts'),
    isPluginEnabled,
  });

  const leaderNav = useLeaderNavigation({
    railGroups,
    activeView: view,
    pathname,
    hasSessionContext: Boolean(sessionId || workspaceLastSession || sessions[0]?.id),
    fullWindow,
    shortcutCommands,
    collapseRight,
    onSelectView: openView,
    onSelectPluginView: (viewPath) => void router.navigate({ to: viewPath as '/sessions' }),
    onToggleRightPanel: onToggleRailRightPanel,
    onOpenSearch: openSwitcher,
    onOpenSettings: () => openView('settings'),
    onNewSession: () => {
      const targetId = project?.id ?? projects[0]?.id;
      if (targetId) void openDraft(targetId);
    },
  });

  const contextKey = `${pathname}:${project?.id ?? ''}:${contextInstanceKey ?? ''}:${rightCollapsed}`;

  return {
    railKeyTipsById: leaderNav.railKeyTips.byId,
    shortcutHostProps: {
      commands: shortcutCommands,
      contextKey,
      railKeyTips: leaderNav.railKeyTips,
      leaderWindowActions: leaderNav.leaderWindowActions,
      leaderSessionActions: leaderNav.leaderSessionActions,
      onFocusComposer: canFocusComposer ? focusComposer : undefined,
      onOpenGlobalSearch: openSwitcher,
    },
  };
}
