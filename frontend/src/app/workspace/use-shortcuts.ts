/**
 * @file 组装工作台全局快捷键命令列表。
 * @implementation 将布局切换、会话导航、统一快捷入口、右侧工具面板与输入框聚焦等动作与统一 when 求值器对齐。
 * @updated 2026-12-14T21:58:00-08:00
 */
import type { Project, Session } from '@shared/types';
import type { WorkspaceLayout } from '@shared/workspace/workspace-layout';
import { useShortcutCommandLabels, type ShortcutCommand } from '@features/shortcuts';
import {
  conditionsForPanel,
  evaluateQuickActionWhen,
  type QuickActionContext,
} from '../quick-actions/registry';
import { adjacentSessionId } from '../session/switcher-model';

export interface WorkspaceShortcutsInput {
  sessions: readonly Session[];
  sessionId?: string;
  project?: Project;
  hasSnapshot: boolean;
  showLeft: boolean;
  canToggleLeft: boolean;
  layout: WorkspaceLayout;
  drawer?: 'navigation' | 'details';
  activePanel?: string;
  fullWindow: boolean;
  gitBusy: boolean;
  terminalLoading: boolean;
  canFocusComposer: boolean;
  changeLayout: (next: WorkspaceLayout) => void;
  closeDrawer: () => void;
  openDrawer: (next: 'navigation' | 'details') => void;
  toggleRight: () => void;
  collapseRight: (focus?: boolean) => void;
  toggleQuickActions: () => void;
  openSwitcher: () => void;
  openShortcutSession: (id: string) => void;
  showGit: () => void;
  openTerminal: () => void;
  openBrowser: () => void;
  focusComposer: () => void;
  openShortcutSettings: () => void;
}

export function useWorkspaceShortcuts(input: WorkspaceShortcutsInput): ShortcutCommand[] {
  const shortcutLabels = useShortcutCommandLabels();
  const previousSession = adjacentSessionId(input.sessions, input.sessionId, -1);
  const nextSession = adjacentSessionId(input.sessions, input.sessionId, 1);

  const actionContext: QuickActionContext = {
    hasSession: Boolean(input.sessionId),
    hasSnapshot: input.hasSnapshot,
    projectAvailable: Boolean(input.project?.available),
    gitBusy: input.gitBusy,
    terminalLoading: input.terminalLoading,
  };

  const shortcutActions: {
    id: keyof typeof shortcutLabels;
    available: boolean;
    run: () => void;
  }[] = [
    {
      id: 'quickActions.open',
      available: true,
      run: input.toggleQuickActions,
    },
    {
      id: 'layout.toggleLeft',
      available: input.canToggleLeft,
      run: () =>
        input.showLeft
          ? input.changeLayout({ ...input.layout, collapsed: !input.layout.collapsed })
          : input.drawer === 'navigation'
            ? input.closeDrawer()
            : input.openDrawer('navigation'),
    },
    {
      id: 'layout.toggleRight',
      available: Boolean(input.activePanel) && !input.gitBusy,
      run: input.toggleRight,
    },
    { id: 'sessions.switch', available: !input.gitBusy, run: input.openSwitcher },
    {
      id: 'sessions.previous',
      available: Boolean(previousSession) && !input.gitBusy,
      run: () => {
        if (previousSession) input.openShortcutSession(previousSession);
      },
    },
    {
      id: 'sessions.next',
      available: Boolean(nextSession) && !input.gitBusy,
      run: () => {
        if (nextSession) input.openShortcutSession(nextSession);
      },
    },
    {
      id: 'panels.git',
      available: evaluateQuickActionWhen(
        conditionsForPanel('atelier.git', 'workspace'),
        actionContext,
      ).ok,
      run: input.showGit,
    },
    {
      id: 'panels.terminal',
      available: evaluateQuickActionWhen(
        conditionsForPanel('atelier.terminal', 'session'),
        actionContext,
      ).ok,
      run: input.openTerminal,
    },
    {
      id: 'panels.browser',
      available: evaluateQuickActionWhen(
        conditionsForPanel('atelier.browser', 'project'),
        actionContext,
      ).ok,
      run: input.openBrowser,
    },
    {
      id: 'composer.focus',
      available: input.canFocusComposer,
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
