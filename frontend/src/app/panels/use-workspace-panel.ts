/**
 * @file 编排工作区功能面板的身份、导航、表驱动打开路由与焦点。
 * @implementation 统一管理右栏布局与焦点，同仓库切换 Git 子视图时复用 selectionId 防重挂载，并收口表驱动 openPanel 入口。
 * @updated 2026-12-22T13:12:00-08:00
 */
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import type { GitPanelTab, WorkbenchPanelId } from '@shared/actions';
import { activeStatuses, type Project, type Session } from '@shared/types';
import type { Snapshot } from '@/api/types';
import type {
  PanelInstance,
  PanelViewProps,
  ProjectPanelTarget,
  SessionPanelTarget,
} from '@/panel-sdk';
import { readGitRepositoryPreference, rememberGitRepository } from '@features/git';
import { planPreviewIdentity, type OpenPlanPreview } from '@features/chat';
import type { SideChatAnchorIntent } from '@features/side-chat';
import type { TerminalLaunchIntent } from '@features/terminal';
import { useTerminalCapabilities } from '@/use-query/terminal/use-terminal-capabilities';
import { notifyTerminalRuntime } from '@/use-query/terminal/runtime-lifecycle';
import { buildPanelIntentPayload } from '../quick-actions/panel-action-runtime';
import { actions, useAppDispatch, useWorkspace, type View } from '../store';
import {
  resolveNextGitBoardRequest,
  type GitPanelFileTarget,
  type GitPanelRequest,
} from './git-board-request';
import { panelLocation, type RoutePanel } from './panel-location';
import { terminalWorkspaceTarget } from './terminal-target';

export { resolveNextGitBoardRequest, type GitPanelRequest };
export interface ExternalPluginPanelRequest {
  readonly pluginId: string;
  readonly instanceId: string;
}
interface SchedulePanelRequest {
  instance: PanelInstance<'atelier.schedule', ProjectPanelTarget>;
  projectId: string;
  taskId?: string;
}
interface PlanPanelRequest {
  instance: PanelInstance<'atelier.plan', SessionPanelTarget>;
  runId: string;
  revision: string;
  automatic: boolean;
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
  const pendingUiAction = useWorkspace((state) => state.workspace.uiAction);
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const route = panelLocation(location.pathname, sessionId, location.state);
  const [gitBoard, setGitBoard] = useState<GitPanelRequest>();
  const [schedulePanel, setSchedulePanel] = useState<SchedulePanelRequest>();
  const [planRequest, setPlanRequest] = useState<PlanPanelRequest>();
  const [externalPluginPanel, setExternalPluginPanel] = useState<ExternalPluginPanelRequest>();
  const planTrigger = useRef<HTMLElement | null>(null);
  const autoPreviewedPlan = useRef(new Map<string, string>());
  const planReturnLayout = useRef<{ collapsed?: string; expanded?: string } | null>(null);
  const [gitBusy, setGitBusy] = useState(false);
  const busyRef = useRef(false);
  const gitSelection = useRef<string | undefined>(undefined);
  const gitTrigger = useRef<HTMLButtonElement>(null);
  const browserTrigger = useRef<HTMLButtonElement>(null);
  const terminalTrigger = useRef<HTMLButtonElement>(null);
  const sideChatTrigger = useRef<HTMLButtonElement>(null);
  const externalToolTriggers = useRef(new Map<string, HTMLButtonElement | null>());
  const registerRailToolTrigger = useCallback(
    (panelId: string, element: HTMLButtonElement | null) => {
      if (panelId === 'atelier.git') {
        (gitTrigger as { current: HTMLButtonElement | null }).current = element;
      } else if (panelId === 'atelier.terminal') {
        (terminalTrigger as { current: HTMLButtonElement | null }).current = element;
      } else if (panelId === 'atelier.browser') {
        (browserTrigger as { current: HTMLButtonElement | null }).current = element;
      } else if (element) {
        externalToolTriggers.current.set(panelId, element);
      } else {
        externalToolTriggers.current.delete(panelId);
      }
    },
    [],
  );
  const [sideChatAnchor, setSideChatAnchor] = useState<SideChatAnchorIntent>();
  const [terminalLaunch, setTerminalLaunch] = useState<TerminalLaunchIntent>();
  const [collapsedPanel, setCollapsedPanel] = useState<string>();
  const [expandedPanel, setExpandedPanel] = useState<string>();
  const planPanel = planRequest?.instance.target.sessionId === sessionId ? planRequest : undefined;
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
  useEffect(() => {
    if (planRequest && planRequest.instance.target.sessionId !== sessionId) {
      planTrigger.current = null;
      planReturnLayout.current = null;
      setPlanRequest(undefined);
    }
  }, [planRequest, sessionId]);
  const canDock = width >= 1120;
  const fullWindow = Boolean(panelKey && (!canDock || expandedPanel === panelKey));
  const { expectedWorkspaceId, canCreate: terminalCanCreate } = terminalWorkspaceTarget(
    sessionId,
    snapshot,
  );

  const planProjectId = snapshot?.session.id === sessionId ? snapshot?.project?.id : undefined;
  const showPlan = useCallback(
    (target: Parameters<OpenPlanPreview>[0], trigger?: HTMLButtonElement) => {
      if (
        !pluginEnabled('atelier.plan') ||
        busyRef.current ||
        target.sessionId !== sessionId ||
        !planProjectId
      )
        return false;
      const instanceId = planPreviewIdentity(target);
      planReturnLayout.current ??= { collapsed: collapsedPanel, expanded: expandedPanel };
      dispatch(actions.setDrawer(undefined));
      gitSelection.current = undefined;
      setGitBoard(undefined);
      setSchedulePanel(undefined);
      setExternalPluginPanel(undefined);
      planTrigger.current =
        trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setCollapsedPanel(undefined);
      setPlanRequest({
        instance: {
          instanceId,
          panelId: 'atelier.plan',
          target: { scope: 'session', sessionId, projectId: planProjectId },
        },
        runId: target.runId,
        revision: target.revision,
        automatic: !trigger,
      });
      return true;
    },
    [collapsedPanel, dispatch, expandedPanel, planProjectId, pluginEnabled, sessionId],
  );

  const reviewingRun =
    autoPreviewPlans && snapshot?.session.status === 'active'
      ? snapshot.runs.findLast(
          (run) => activeStatuses.includes(run.status) && run.livePlan?.phase === 'planning',
        )
      : undefined;
  const latestRevision = reviewingRun?.livePlan?.revisions.at(-1);
  const reviewRunId = reviewingRun?.id;
  const reviewRevision = latestRevision?.state === 'review' ? latestRevision.revision : undefined;
  const openPlanId = planPanel?.instance.instanceId;
  useEffect(() => {
    // Do not dismiss a Git, scheduling, or external companion panel to bring up a background review.
    if (
      !sessionId ||
      !reviewRunId ||
      !reviewRevision ||
      gitBoard ||
      schedulePanel ||
      externalPluginPanel ||
      gitBusy
    )
      return;
    const target = { sessionId, runId: reviewRunId, revision: reviewRevision };
    const id = planPreviewIdentity(target);
    if (autoPreviewedPlan.current.get(sessionId) === id) return;
    if (openPlanId === id || showPlan(target)) autoPreviewedPlan.current.set(sessionId, id);
  }, [
    externalPluginPanel,
    gitBoard,
    gitBusy,
    openPlanId,
    reviewRevision,
    reviewRunId,
    schedulePanel,
    sessionId,
    showPlan,
  ]);

  function restorePlanFocus() {
    const trigger = planTrigger.current;
    requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    });
  }

  function clearPlan(restoreFocus = false) {
    if (restoreFocus) {
      setCollapsedPanel(planReturnLayout.current?.collapsed);
      setExpandedPanel(planReturnLayout.current?.expanded);
      restorePlanFocus();
    }
    setPlanRequest(undefined);
    planTrigger.current = null;
    planReturnLayout.current = null;
  }

  function openGit(
    target?: Project,
    tab?: GitPanelTab,
    fileTarget?: GitPanelFileTarget,
    commitOid?: string,
  ) {
    if (!pluginEnabled('atelier.git', target?.id) || busyRef.current) return;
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
      linkedTree,
      undefined,
      fileTarget,
      commitOid,
    );
    if (reusedSelection && !tab && !fileTarget && !commitOid) return;
    if (!gitBoard) setExpandedPanel(undefined);
    gitSelection.current = next.selectionId;
    setGitBoard(next);
  }
  function showGit(
    fallback?: Project,
    projects: readonly Project[] = [],
    tab?: GitPanelTab,
    fileTarget?: GitPanelFileTarget,
    commitOid?: string,
  ): Project | undefined {
    if (busyRef.current) return gitBoard?.project ?? fallback;
    if (gitBoard && !tab && !fileTarget && !commitOid) {
      if (!pluginEnabled('atelier.git', gitBoard.project?.id)) return undefined;
      setCollapsedPanel(undefined);
      return gitBoard.project;
    }
    const saved = readGitRepositoryPreference();
    const currentGitProject =
      gitBoard?.project && pluginEnabled('atelier.git', gitBoard.project.id)
        ? gitBoard.project
        : undefined;
    const savedProject = projects.find(
      (item) => item.id === saved && item.available && pluginEnabled('atelier.git', item.id),
    );
    const target = currentGitProject ?? savedProject ?? fallback;
    if (!pluginEnabled('atelier.git', target?.id)) return undefined;
    openGit(target, tab, fileTarget, commitOid);
    return target;
  }
  function selectGit(selectionId: string, target: Project) {
    if (gitSelection.current !== selectionId || busyRef.current) return;
    if (!pluginEnabled('atelier.git', target.id)) return;
    dispatch(actions.clearPanelIntent({ panelId: 'atelier.git', keepProjectId: target.id }));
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
    dispatch(actions.clearPanelIntent({ panelId: 'atelier.git' }));
  }
  function openSchedule(projectId: string, taskId?: string) {
    if (!pluginEnabled('atelier.schedules', projectId) || busyRef.current) return;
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
        panelId: 'atelier.schedule',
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
    dispatch(actions.clearPanelIntent({ panelId: 'atelier.schedule' }));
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
      requestAnimationFrame(() => {
        const trigger = externalToolTriggers.current.get(closingPluginId);
        if (trigger?.isConnected) {
          trigger.scrollIntoView?.({ block: 'nearest' });
          trigger.focus({ preventScroll: true });
        }
      });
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
    schedule: NonNullable<typeof schedulePanel>,
    layoutActions: Pick<
      PanelViewProps,
      'expanded' | 'expandable' | 'onRequestHide' | 'onRequestExpand'
    >,
    projects: readonly Project[],
    sessions: readonly Session[],
    onOpenSession: (id: string) => void,
  ) {
    return {
      instance: schedule.instance,
      visible: true,
      ...layoutActions,
      panel: {
        projectId: schedule.projectId,
        initialTaskId: schedule.taskId,
        projects,
        sessions,
        onOpenSession,
        onDeleted: clearSchedule,
      },
    };
  }
  function openRoute(panel: RoutePanel) {
    const requiredPlugin =
      panel === 'browser'
        ? 'atelier.browser'
        : panel === 'terminal'
          ? 'atelier.terminal'
          : 'atelier.side-chat';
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
          ? 'atelier.browser'
          : route.routePanel === 'terminal'
            ? 'atelier.terminal'
            : 'atelier.side-chat';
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
    if (!pluginEnabled('atelier.side-chat') || !sessionId || busyRef.current) return;
    setSideChatAnchor({
      parentId: sessionId,
      anchorMessageId: messageId,
      idempotencyKey: crypto.randomUUID(),
    });
    openRoute('side-chat');
  }
  function openTerminal(options?: { autoLaunch?: boolean }) {
    if (!pluginEnabled('atelier.terminal') || busyRef.current) return;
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
      requestAnimationFrame(() => {
        const trigger =
          activePanel === 'git'
            ? gitTrigger.current
            : activePanel === 'terminal'
              ? terminalTrigger.current
              : activePanel === 'side-chat'
                ? sideChatTrigger.current
                : activePanel === 'browser'
                  ? browserTrigger.current
                  : activePanel
                    ? (externalToolTriggers.current.get(activePanel) ?? null)
                    : null;
        trigger?.scrollIntoView?.({ block: 'nearest' });
        trigger?.focus({ preventScroll: true });
      });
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
      'atelier.git': () => {
        if (options?.forceProject) {
          if (!pluginEnabled('atelier.git', options.forceProject.id) || busyRef.current) {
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
      'atelier.terminal': () => {
        openTerminal({ autoLaunch: !options?.skipAutoLaunch });
        return { projectId: snapshot?.project?.id };
      },
      'atelier.browser': () => {
        openRoute('browser');
        return { projectId: snapshot?.project?.id };
      },
      'atelier.side-chat': () => {
        openRoute('side-chat');
        return { projectId: snapshot?.project?.id };
      },
      'atelier.schedule': () => {
        const targetId = options?.forceProject?.id ?? options?.fallbackProject?.id;
        if (!targetId || !pluginEnabled('atelier.schedules', targetId) || busyRef.current) {
          return {};
        }
        openSchedule(targetId);
        return { projectId: targetId };
      },
      'atelier.plan': () => ({ projectId: planProjectId }),
    };
    return handlers[panelId]();
  }

  const handlePendingUiAction = useEffectEvent((pending: NonNullable<typeof pendingUiAction>) => {
    dispatch(actions.acknowledgeUiAction(pending.requestId));
    if (pending.sessionId !== sessionId) return;
    const { target } = pending;
    if (target.kind === 'view') {
      if (
        target.view === 'schedules' &&
        !pluginEnabled('atelier.schedules', pending.projectId ?? currentProject?.id)
      ) {
        return;
      }
      openView?.(target.view);
      return;
    }
    const panelPluginId =
      target.panelId === 'atelier.schedule' ? 'atelier.schedules' : target.panelId;
    const forcedProject = pending.projectId
      ? projects.find((item) => item.id === pending.projectId)
      : currentProject;
    const targetProjectId = pending.projectId ?? forcedProject?.id ?? currentProject?.id;
    if (!pluginEnabled(panelPluginId, targetProjectId)) return;
    const opened = openPanel(target.panelId, {
      tab: target.tab,
      fallbackProject: currentProject,
      projects,
      forceProject: forcedProject,
      skipAutoLaunch: Boolean(target.panelAction),
    });
    const resolvedProjectId = opened.projectId ?? forcedProject?.id ?? currentProject?.id;
    const canDispatchIntent = target.panelId !== 'atelier.schedule' || Boolean(resolvedProjectId);
    const intentPayload = canDispatchIntent
      ? buildPanelIntentPayload(target.panelId, target.panelAction, {
          projectId: resolvedProjectId,
          sessionId,
        })
      : undefined;
    if (intentPayload) {
      dispatch(actions.requestPanelIntent(intentPayload));
    }
  });

  useEffect(() => {
    if (!pendingUiAction) return;
    handlePendingUiAction(pendingUiAction);
  }, [pendingUiAction]);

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
