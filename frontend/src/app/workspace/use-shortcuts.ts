/**
 * @file 组装工作台全局快捷键命令列表。
 * @implementation 将布局切换、会话导航、统一快捷入口、右侧工具面板与输入框聚焦等动作与统一 when 求值器对齐。
 * @updated 2026-12-14T23:21:00-08:00
 */
import type { Project, Session } from '@shared/types';
import { useShortcutCommandLabels, type ShortcutCommand } from '@features/shortcuts';
import {
  conditionsForPanel,
  evaluateQuickActionWhen,
  type QuickActionContext,
} from '../quick-actions/registry';
import { dispatchWorkspaceCommand } from '@/utils/workspace-commands';
import { adjacentSessionId } from '../session/switcher-model';
import { BUILTIN_PANEL_IDS, HOST_PLUGIN_IDS } from '../panels/registry';

export interface WorkspaceShortcutsInput {
  sessions: readonly Session[];
  sessionId?: string;
  project?: Project;
  hasSnapshot: boolean;
  showLeft: boolean;
  canToggleLeft: boolean;
  drawer?: 'navigation' | 'details';
  activePanel?: string;
  isTicketsMode?: boolean;
  hasProjects?: boolean;
  fullWindow: boolean;
  canDock: boolean;
  gitBusy: boolean;
  terminalLoading: boolean;
  canFocusComposer: boolean;
  toggleLeft: () => void;
  closeDrawer: () => void;
  openDrawer: (next: 'navigation' | 'details') => void;
  toggleRight: () => void;
  toggleExpanded: () => void;
  closePanel: () => void;
  collapseRight: (focus?: boolean) => void;
  toggleQuickActions: () => void;
  openSwitcher: () => void;
  openShortcutSession: (id: string) => void;
  showGit: () => void;
  openTerminal: () => void;
  openBrowser: () => void;
  focusComposer: () => void;
  openShortcutSettings: () => void;
  isPluginEnabled?: (pluginId: string) => boolean;
}

export function useWorkspaceShortcuts(input: WorkspaceShortcutsInput): ShortcutCommand[] {
  const shortcutLabels = useShortcutCommandLabels();
  const isPluginEnabled = input.isPluginEnabled ?? (() => true);
  const ticketsEnabled = isPluginEnabled(HOST_PLUGIN_IDS.tickets);
  const gitEnabled = isPluginEnabled(HOST_PLUGIN_IDS.git);
  const terminalEnabled = isPluginEnabled(HOST_PLUGIN_IDS.terminal);
  const browserEnabled = isPluginEnabled(HOST_PLUGIN_IDS.browser);
  const previousSession = adjacentSessionId(input.sessions, input.sessionId, -1);
  const nextSession = adjacentSessionId(input.sessions, input.sessionId, 1);

  const actionContext: QuickActionContext = {
    hasSession: Boolean(input.sessionId),
    hasSnapshot: input.hasSnapshot,
    projectAvailable: Boolean(input.project?.available),
    gitBusy: input.gitBusy,
    terminalLoading: input.terminalLoading,
  };

  const inChatWorkspace = !input.isTicketsMode;

  const shortcutActions: {
    id: keyof typeof shortcutLabels;
    available: boolean;
    run: () => void;
  }[] = [
    {
      id: 'quickActions.open',
      available: true,
      run: () => {
        if (input.isTicketsMode) {
          dispatchWorkspaceCommand('view.chat');
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() => input.toggleQuickActions()),
          );
          return;
        }
        input.toggleQuickActions();
      },
    },
    {
      id: 'view.chat',
      available: Boolean(input.isTicketsMode) || !input.canToggleLeft,
      run: () => dispatchWorkspaceCommand('view.chat'),
    },
    {
      id: 'view.tickets',
      available: ticketsEnabled && inChatWorkspace,
      run: () => dispatchWorkspaceCommand('view.tickets'),
    },
    {
      id: 'tickets.create',
      available: ticketsEnabled && Boolean(input.isTicketsMode) && Boolean(input.hasProjects),
      run: () => dispatchWorkspaceCommand('tickets.create'),
    },
    {
      id: 'tickets.search',
      available: ticketsEnabled && Boolean(input.isTicketsMode),
      run: () => dispatchWorkspaceCommand('tickets.search'),
    },
    {
      id: 'layout.toggleLeft',
      available: inChatWorkspace && input.canToggleLeft,
      run: () =>
        input.showLeft
          ? input.toggleLeft()
          : input.drawer === 'navigation'
            ? input.closeDrawer()
            : input.openDrawer('navigation'),
    },
    {
      id: 'layout.toggleRight',
      available: inChatWorkspace && Boolean(input.activePanel) && !input.gitBusy,
      run: input.toggleRight,
    },
    {
      id: 'panel.toggleFullscreen',
      available: inChatWorkspace && Boolean(input.activePanel) && input.canDock && !input.gitBusy,
      run: input.toggleExpanded,
    },
    {
      id: 'panel.close',
      available: inChatWorkspace && Boolean(input.activePanel) && !input.gitBusy,
      run: input.closePanel,
    },
    {
      id: 'sessions.switch',
      available: !input.gitBusy,
      run: () => {
        if (input.isTicketsMode) dispatchWorkspaceCommand('view.chat');
        input.openSwitcher();
      },
    },
    {
      id: 'sessions.previous',
      available: inChatWorkspace && Boolean(previousSession) && !input.gitBusy,
      run: () => {
        if (previousSession) input.openShortcutSession(previousSession);
      },
    },
    {
      id: 'sessions.next',
      available: inChatWorkspace && Boolean(nextSession) && !input.gitBusy,
      run: () => {
        if (nextSession) input.openShortcutSession(nextSession);
      },
    },
    {
      id: 'panels.git',
      available:
        gitEnabled &&
        inChatWorkspace &&
        evaluateQuickActionWhen(
          conditionsForPanel(BUILTIN_PANEL_IDS.git, 'workspace'),
          actionContext,
        ).ok,
      run: input.showGit,
    },
    {
      id: 'panels.terminal',
      available:
        terminalEnabled &&
        inChatWorkspace &&
        evaluateQuickActionWhen(
          conditionsForPanel(BUILTIN_PANEL_IDS.terminal, 'session'),
          actionContext,
        ).ok,
      run: input.openTerminal,
    },
    {
      id: 'panels.browser',
      available:
        browserEnabled &&
        inChatWorkspace &&
        evaluateQuickActionWhen(
          conditionsForPanel(BUILTIN_PANEL_IDS.browser, 'project'),
          actionContext,
        ).ok,
      run: input.openBrowser,
    },
    {
      id: 'composer.focus',
      available: inChatWorkspace && input.canFocusComposer,
      run: input.focusComposer,
    },
    {
      id: 'shortcuts.settings',
      available: !input.gitBusy,
      run: () => {
        if (input.fullWindow) input.collapseRight(false);
        input.openShortcutSettings();
      },
    },
  ];

  return shortcutActions.flatMap((action) => {
    const label = shortcutLabels[action.id];
    return label ? [{ ...label, ...action }] : [];
  });
}
