/**
 * @file 编排工作区功能面板的身份、导航、表驱动打开路由与焦点。
 * @implementation 统一管理右栏布局与焦点，复用同仓库 Git 面板身份并记录显式选中的工作树。
 * @updated 2027-01-01T16:50:00+08:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import type { GitPanelTab, WorkbenchPanelId } from '@shared/actions';
import type { Project, Session } from '@shared/types';
import type { Snapshot } from '@/api/types';
import type { PanelViewProps } from '@/panel-sdk';
import { readGitRepositoryPreference, rememberGitRepository } from '@features/git';
import type { SideChatAnchorIntent } from '@features/side-chat';
import type { TerminalLaunchIntent } from '@features/terminal';
import { useTerminalCapabilities } from '@/use-query/terminal/use-terminal-capabilities';
import { notifyTerminalRuntime } from '@/use-query/terminal/runtime-lifecycle';
import { actions, useAppDispatch, type View } from '../store';
import {
  resolveNextGitBoardRequest,
  type GitPanelFileTarget,
  type GitPanelRequest,
} from './git-board-request';
import { panelLocation, type RoutePanel } from './panel-location';
import { BUILTIN_PANEL_IDS, HOST_PLUGIN_IDS } from './registry';
import { buildSchedulePanelView, type SchedulePanelRequest } from './schedule-panel-view';
import { terminalWorkspaceTarget } from './terminal-target';
import { useWorkspacePanelIntent } from './use-workspace-panel-intent';
import { useWorkspacePanelTriggers } from './use-workspace-panel-triggers';
import { useWorkspacePlanPanel } from './use-workspace-plan-panel';

export { resolveNextGitBoardRequest, type GitPanelRequest };
export interface ExternalPluginPanelRequest {
  readonly pluginId: string;
  readonly instanceId: string;
}

export function useWorkspacePanel({
  sessionId,
  snapshot,
  width,
  projects = [],
  currentProject,
  openView,
  autoPreviewPlans = false,
  terminalEnabled = true,
  isPluginEnabled,
}: {
  sessionId?: string;
  snapshot?: Snapshot;
  width: number;
  projects?: readonly Project[];
  currentProject?: Project;
  openView?: (view: View) => void;
  autoPreviewPlans?: boolean;
  terminalEnabled?: boolean;
  isPluginEnabled?: (pluginId: string, projectId?: string | null) => boolean;
}) {
  const pluginEnabled = useCallback(
    (pluginId: string, projectId?: string | null) =>
      isPluginEnabled ? isPluginEnabled(pluginId, projectId) : true,
    [isPluginEnabled],
  );
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const route = panelLocation(location.pathname, sessionId, location.state);
  const [gitBoard, setGitBoard] = useState<GitPanelRequest>();
  const [schedulePanel, setSchedulePanel] = useState<SchedulePanelRequest>();
  const [externalPluginPanel, setExternalPluginPanel] = useState<ExternalPluginPanelRequest>();
  const [gitBusy, setGitBusy] = useState(false);
  const busyRef = useRef(false);
  const gitSelection = useRef<string | undefined>(undefined);
  const {
    gitTrigger,
    browserTrigger,
    terminalTrigger,
    sideChatTrigger,
    registerRailToolTrigger,
    focusExternalTrigger,
    focusActiveTrigger,
  } = useWorkspacePanelTriggers();
  const [sideChatAnchor, setSideChatAnchor] = useState<SideChatAnchorIntent>();
  const [terminalLaunch, setTerminalLaunch] = useState<TerminalLaunchIntent>();
  const [collapsedPanel, setCollapsedPanel] = useState<string>();
  const [expandedPanel, setExpandedPanel] = useState<string>();
  const onBeforeShowPlan = useCallback(() => {
    dispatch(actions.setDrawer(undefined));
    gitSelection.current = undefined;
    setGitBoard(undefined);
    setSchedulePanel(undefined);
    setExternalPluginPanel(undefined);
  }, [dispatch]);
  const { planPanel, planProjectId, showPlan, clearPlan, restorePlanFocus } = useWorkspacePlanPanel(
    {
      sessionId,
      snapshot,
      autoPreviewPlans,
      busyRef,
      gitBusy,
      hasOtherPanelOpen: Boolean(gitBoard || schedulePanel || externalPluginPanel),
      pluginEnabled,
      collapsedPanel,
      expandedPanel,
      setCollapsedPanel,
      setExpandedPanel,
      onBeforeShowPlan,
    },
  );
  const activePanel = gitBoard
    ? 'git'
    : schedulePanel
      ? 'schedule'
      : planPanel
        ? 'plan'
        : externalPluginPanel
          ? externalPluginPanel.pluginId
          : route.routePanel;
  const panelKey =
    gitBoard?.instance.instanceId ??
    schedulePanel?.instance.instanceId ??
    planPanel?.instance.instanceId ??
    externalPluginPanel?.instanceId ??
    (activePanel ? location.href : undefined);
  const rightCollapsed = panelKey !== undefined && collapsedPanel === panelKey;
  const capabilities = useTerminalCapabilities({
    poll: terminalEnabled && activePanel === 'terminal' && !rightCollapsed,
  });
  const runtimeId = capabilities.data?.runtimeId;
  useEffect(() => {
    if (!runtimeId) return;
    notifyTerminalRuntime(runtimeId);
  }, [runtimeId]);
  useEffect(() => {
    setTerminalLaunch(undefined);
    setSideChatAnchor((current) => (current?.parentId === sessionId ? current : undefined));
    dispatch(actions.clearPanelIntent({ keepSessionId: sessionId }));
  }, [dispatch, sessionId]);
  const canDock = width >= 1120;
  const fullWindow = Boolean(panelKey && (!canDock || expandedPanel === panelKey));
  const { expectedWorkspaceId, canCreate: terminalCanCreate } = terminalWorkspaceTarget(
    sessionId,
    snapshot,
  );

  function openGit(
    target?: Project,
    tab?: GitPanelTab,
    fileTarget?: GitPanelFileTarget,
    commitOid?: string,
    worktreeId?: string,
  ) {
    if (!pluginEnabled(HOST_PLUGIN_IDS.git, target?.id) || busyRef.current) return;
    clearPlan();
    setCollapsedPanel(undefined);
    setSchedulePanel(undefined);
    setExternalPluginPanel(undefined);
    const linkedTree =
      target && snapshot?.project?.id === target.id && snapshot.workspace?.mode === 'linked'
        ? snapshot.workspace.id
        : undefined;
    const { next, reusedSelection } = resolveNextGitBoardRequest(
      gitBoard,
      target,
      tab,
      worktreeId ?? linkedTree,
      undefined,
      fileTarget,
      commitOid,
    );
    if (reusedSelection && !tab && !fileTarget && !commitOid) return;
    if (!gitBoard) setExpandedPanel(undefined);
    gitSelection.current = next.selectionId;
    setGitBoard(next);
  }
  const selectGitTree = useCallback((selectionId: string, tree: string) => {
    if (gitSelection.current !== selectionId || busyRef.current) return;
    setGitBoard((board) =>
      board?.selectionId === selectionId && board.tree !== tree ? { ...board, tree } : board,
    );
  }, []);
  function showGit(
    fallback?: Project,
    projects: readonly Project[] = [],
    tab?: GitPanelTab,
    fileTarget?: GitPanelFileTarget,
    commitOid?: string,
  ): Project | undefined {
    if (busyRef.current) return gitBoard?.project ?? fallback;
    if (gitBoard && !tab && !fileTarget && !commitOid) {
      if (!pluginEnabled(HOST_PLUGIN_IDS.git, gitBoard.project?.id)) return undefined;
      setCollapsedPanel(undefined);
      return gitBoard.project;
    }
    const saved = readGitRepositoryPreference();
    const currentGitProject =
      gitBoard?.project && pluginEnabled(HOST_PLUGIN_IDS.git, gitBoard.project.id)
        ? gitBoard.project
        : undefined;
    const savedProject = projects.find(
      (item) => item.id === saved && item.available && pluginEnabled(HOST_PLUGIN_IDS.git, item.id),
    );
    const target = currentGitProject ?? savedProject ?? fallback;
    if (!pluginEnabled(HOST_PLUGIN_IDS.git, target?.id)) return undefined;
    openGit(target, tab, fileTarget, commitOid);
    return target;
  }
  function selectGit(selectionId: string, target: Project) {
    if (gitSelection.current !== selectionId || busyRef.current) return;
    if (!pluginEnabled(HOST_PLUGIN_IDS.git, target.id)) return;
    dispatch(
      actions.clearPanelIntent({ panelId: BUILTIN_PANEL_IDS.git, keepProjectId: target.id }),
    );
    openGit(target);
    rememberGitRepository(target.id);
  }
  function reportGitBusy(selectionId: string, busy: boolean) {
    if (gitSelection.current !== selectionId) return;
    busyRef.current = busy;
    setGitBusy(busy);
  }
  function clearGit() {
    gitSelection.current = undefined;
    busyRef.current = false;
    setGitBoard(undefined);
    setGitBusy(false);
    setExpandedPanel(undefined);
    setCollapsedPanel(undefined);
    dispatch(actions.clearPanelIntent({ panelId: BUILTIN_PANEL_IDS.git }));
  }
  function openSchedule(projectId: string, taskId?: string) {
    if (!pluginEnabled(HOST_PLUGIN_IDS.schedules, projectId) || busyRef.current) return;
    clearPlan();
    setCollapsedPanel(undefined);
    if (gitBoard) clearGit();
    setExternalPluginPanel(undefined);
    if (schedulePanel?.projectId === projectId) {
      setSchedulePanel({ ...schedulePanel, taskId });
      return;
    }
    setExpandedPanel(undefined);
    setSchedulePanel({
      instance: {
        instanceId: crypto.randomUUID(),
        panelId: BUILTIN_PANEL_IDS.schedule,
        target: { scope: 'project', projectId },
      },
      projectId,
      taskId,
    });
  }
  function clearSchedule() {
    setSchedulePanel(undefined);
    setExpandedPanel(undefined);
    setCollapsedPanel(undefined);
    dispatch(actions.clearPanelIntent({ panelId: BUILTIN_PANEL_IDS.schedule }));
  }
  function openExternalPlugin(pluginId: string) {
    if (!pluginEnabled(pluginId, currentProject?.id) || busyRef.current) return;
    clearPlan();
    setCollapsedPanel(undefined);
    dispatch(actions.setDrawer(undefined));
    if (gitBoard) clearGit();
    if (schedulePanel) clearSchedule();
    if (externalPluginPanel?.pluginId === pluginId) return;
    setExpandedPanel(undefined);
    setExternalPluginPanel({
      pluginId,
      instanceId: `external-plugin:${pluginId}`,
    });
  }
  function clearExternalPlugin(restoreFocus = false) {
    const closingPluginId = externalPluginPanel?.pluginId;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const focusWasInRightPanel =
      !activeEl ||
      activeEl === document.body ||
      Boolean(
        activeEl instanceof HTMLElement && activeEl.closest('.right-panel, [data-right-panel]'),
      );
    setExternalPluginPanel(undefined);
    setExpandedPanel(undefined);
    setCollapsedPanel(undefined);
    if (restoreFocus && focusWasInRightPanel && closingPluginId) {
      focusExternalTrigger(closingPluginId);
    }
  }
  function toggleExternalPlugin(pluginId: string) {
    if (externalPluginPanel?.pluginId === pluginId) {
      toggleRight();
      return;
    }
    openExternalPlugin(pluginId);
  }
  function buildScheduleView(
    schedule: SchedulePanelRequest,
    layoutActions: Pick<
      PanelViewProps,
      'expanded' | 'expandable' | 'onRequestHide' | 'onRequestExpand'
    >,
    projects: readonly Project[],
    sessions: readonly Session[],
    onOpenSession: (id: string) => void,
  ) {
    return buildSchedulePanelView(
      schedule,
      layoutActions,
      projects,
      sessions,
      onOpenSession,
      clearSchedule,
    );
  }
  function openRoute(panel: RoutePanel) {
    const requiredPlugin =
      panel === 'browser'
        ? HOST_PLUGIN_IDS.browser
        : panel === 'terminal'
          ? HOST_PLUGIN_IDS.terminal
          : HOST_PLUGIN_IDS.sideChat;
    if (!pluginEnabled(requiredPlugin) || !sessionId || busyRef.current) return;
    clearPlan();
    setCollapsedPanel(undefined);
    dispatch(actions.setDrawer(undefined));
    if (gitBoard) clearGit();
    if (schedulePanel) clearSchedule();
    setExternalPluginPanel(undefined);
    if (route.routePanel && route.routePanel !== panel) {
      const prevPanelId =
        route.routePanel === 'browser'
          ? BUILTIN_PANEL_IDS.browser
          : route.routePanel === 'terminal'
            ? BUILTIN_PANEL_IDS.terminal
            : BUILTIN_PANEL_IDS.sideChat;
      dispatch(actions.clearPanelIntent({ panelId: prevPanelId }));
    }
    if (route.routePanel === panel) return;
    setExpandedPanel(undefined);
    void navigate({
      to:
        panel === 'browser'
          ? '/sessions/$sessionId/browser'
          : panel === 'terminal'
            ? '/sessions/$sessionId/terminal'
            : '/sessions/$sessionId/side-chat',
      params: { sessionId },
      replace: Boolean(route.routePanel),
      state: {
        workspacePanelReturn: route.contentPath,
      },
    });
  }
  function openSideChatFromMessage(messageId: string) {
    if (!pluginEnabled(HOST_PLUGIN_IDS.sideChat) || !sessionId || busyRef.current) return;
    setSideChatAnchor({
      parentId: sessionId,
      anchorMessageId: messageId,
      idempotencyKey: crypto.randomUUID(),
    });
    openRoute('side-chat');
  }
  function openTerminal(options?: { autoLaunch?: boolean }) {
    if (!pluginEnabled(HOST_PLUGIN_IDS.terminal) || busyRef.current) return;
    if (
      options?.autoLaunch !== false &&
      route.routePanel !== 'terminal' &&
      capabilities.data?.supported &&
      snapshot?.project &&
      sessionId &&
      terminalCanCreate
    ) {
      setTerminalLaunch({
        terminalId: crypto.randomUUID(),
        runtimeId: capabilities.data.runtimeId,
        sessionId,
        projectId: snapshot.project.id,
        expectedWorkspaceId,
      });
    }
    openRoute('terminal');
  }
  function collapseRight(restoreFocus = true) {
    if (busyRef.current || !panelKey) return;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const focusWasInRightPanel =
      !activeEl ||
      activeEl === document.body ||
      Boolean(
        activeEl instanceof HTMLElement && activeEl.closest('.right-panel, [data-right-panel]'),
      );
    setCollapsedPanel(panelKey);
    if (restoreFocus && activePanel === 'plan') {
      restorePlanFocus();
    } else if (restoreFocus && focusWasInRightPanel) {
      focusActiveTrigger(activePanel);
    }
  }
  function toggleRight() {
    if (busyRef.current || !panelKey) return;
    if (rightCollapsed) setCollapsedPanel(undefined);
    else collapseRight();
  }
  function toggleExpanded() {
    if (!canDock || !panelKey) return;
    setExpandedPanel((current) => (current === panelKey ? undefined : panelKey));
  }
  function dockRight() {
    setExpandedPanel(undefined);
  }
  function openPanel(
    panelId: WorkbenchPanelId,
    options?: {
      tab?: GitPanelTab;
      fileTarget?: GitPanelFileTarget;
      commitOid?: string;
      fallbackProject?: Project;
      projects?: readonly Project[];
      forceProject?: Project;
      skipAutoLaunch?: boolean;
    },
  ): { projectId?: string } {
    const handlers: Record<WorkbenchPanelId, () => { projectId?: string }> = {
      [BUILTIN_PANEL_IDS.git]: () => {
        if (options?.forceProject) {
          if (!pluginEnabled(HOST_PLUGIN_IDS.git, options.forceProject.id) || busyRef.current) {
            return {};
          }
          openGit(options.forceProject, options.tab, options.fileTarget, options.commitOid);
          return { projectId: options.forceProject.id };
        }
        const resolved = showGit(
          options?.fallbackProject,
          options?.projects ?? [],
          options?.tab,
          options?.fileTarget,
          options?.commitOid,
        );
        return resolved ? { projectId: resolved.id } : {};
      },
      [BUILTIN_PANEL_IDS.terminal]: () => {
        openTerminal({ autoLaunch: !options?.skipAutoLaunch });
        return { projectId: snapshot?.project?.id };
      },
      [BUILTIN_PANEL_IDS.browser]: () => {
        openRoute('browser');
        return { projectId: snapshot?.project?.id };
      },
      [BUILTIN_PANEL_IDS.sideChat]: () => {
        openRoute('side-chat');
        return { projectId: snapshot?.project?.id };
      },
      [BUILTIN_PANEL_IDS.schedule]: () => {
        const targetId = options?.forceProject?.id ?? options?.fallbackProject?.id;
        if (!targetId || !pluginEnabled(HOST_PLUGIN_IDS.schedules, targetId) || busyRef.current) {
          return {};
        }
        openSchedule(targetId);
        return { projectId: targetId };
      },
      [BUILTIN_PANEL_IDS.plan]: () => ({ projectId: planProjectId }),
    };
    return handlers[panelId]();
  }

  useWorkspacePanelIntent({
    sessionId,
    projects,
    currentProject,
    openView,
    pluginEnabled,
    openPanel,
  });

  return {
    activePanel,
    openPanel,
    quickActionsOpen,
    setQuickActionsOpen,
    toggleQuickActions: () => setQuickActionsOpen((prev) => !prev),
    gitBoard,
    gitBusy,
    gitTrigger,
    openGit,
    showGit,
    selectGit,
    selectGitTree,
    clearGit,
    reportGitBusy,
    schedulePanel,
    openSchedule,
    clearSchedule,
    buildScheduleView,
    externalPluginPanel,
    openExternalPlugin,
    toggleExternalPlugin,
    clearExternalPlugin: () => clearExternalPlugin(false),
    closeExternalPlugin: () => clearExternalPlugin(true),
    registerRailToolTrigger,
    planPanel,
    openPlan: showPlan,
    clearPlan: () => clearPlan(false),
    closePlan: () => clearPlan(true),
    browserTrigger,
    openBrowser: () => openRoute('browser'),
    toggleBrowser: () => (activePanel === 'browser' ? toggleRight() : openRoute('browser')),
    terminalTrigger,
    terminalLaunch,
    toggleTerminal: () => (activePanel === 'terminal' ? toggleRight() : openTerminal()),
    openTerminal,
    sideChatTrigger,
    sideChatAnchor,
    openSideChatFromMessage,
    clearSideChatAnchor: (idempotencyKey: string) =>
      setSideChatAnchor((current) =>
        current?.idempotencyKey === idempotencyKey ? undefined : current,
      ),
    toggleSideChat: () => (activePanel === 'side-chat' ? toggleRight() : openRoute('side-chat')),
    rightCollapsed,
    fullWindow,
    canDock,
    toggleRight,
    collapseRight,
    toggleExpanded,
    dockRight,
    terminalCanCreate: Boolean(terminalCanCreate),
    expectedWorkspaceId,
    terminalLoading: capabilities.isPending || snapshot?.session.id !== sessionId,
  };
}
