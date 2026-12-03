/**
 * @file 编排工作区功能面板的身份、导航和焦点。
 * @implementation 统一管理右栏布局与焦点；有符合条件的新评审时按修订自动预览，不打断 Git 或定时任务。
 * @updated 2026-11-30T15:20:00+08:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { activeStatuses, type Project, type Session } from '@shared/types';
import type { Snapshot } from '@/api/types';
import type {
  PanelInstance,
  PanelViewProps,
  ProjectPanelTarget,
  SessionPanelTarget,
  WorkspacePanelTarget,
} from '@/panel-sdk';
import {
  readGitRepositoryPreference,
  rememberGitRepository,
} from '@/features/git/repository-preference';
import { planPreviewIdentity, type OpenPlanPreview } from '@/features/chat/plan-preview-target';
import type { SideChatAnchorIntent } from '@/features/side-chat/types';
import type { TerminalLaunchIntent } from '@/features/terminal';
import { activateTerminalRuntime } from '@/features/terminal/terminal-client';
import { useTerminalCapabilities } from '@/use-query/terminal/use-terminal-capabilities';
import { actions, useAppDispatch } from '../store';
import { panelLocation, type RoutePanel } from './panel-location';
import { terminalWorkspaceTarget } from './terminal-target';

interface GitPanelRequest {
  instance: PanelInstance<'atelier.git', WorkspacePanelTarget>;
  selectionId: string;
  project?: Project;
  tree?: string;
  tab?: 'files' | 'history' | 'worktrees';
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
  autoPreviewPlans = false,
}: {
  sessionId?: string;
  snapshot?: Snapshot;
  width: number;
  autoPreviewPlans?: boolean;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const route = panelLocation(location.pathname, sessionId, location.state);
  const [gitBoard, setGitBoard] = useState<GitPanelRequest>();
  const [schedulePanel, setSchedulePanel] = useState<SchedulePanelRequest>();
  const [planRequest, setPlanRequest] = useState<PlanPanelRequest>();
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
  const [sideChatAnchor, setSideChatAnchor] = useState<SideChatAnchorIntent>();
  const [terminalLaunch, setTerminalLaunch] = useState<TerminalLaunchIntent>();
  const [collapsedPanel, setCollapsedPanel] = useState<string>();
  const [expandedPanel, setExpandedPanel] = useState<string>();
  const capabilities = useTerminalCapabilities();
  useEffect(() => {
    if (capabilities.data) activateTerminalRuntime(capabilities.data.runtimeId);
  }, [capabilities.data?.runtimeId]);
  useEffect(() => {
    setTerminalLaunch(undefined);
    setSideChatAnchor((current) => (current?.parentId === sessionId ? current : undefined));
  }, [sessionId]);
  useEffect(() => {
    if (planRequest && planRequest.instance.target.sessionId !== sessionId) {
      planTrigger.current = null;
      planReturnLayout.current = null;
      setPlanRequest(undefined);
    }
  }, [planRequest, sessionId]);
  const planPanel = planRequest?.instance.target.sessionId === sessionId ? planRequest : undefined;
  const activePanel = gitBoard
    ? 'git'
    : schedulePanel
      ? 'schedule'
      : planPanel
        ? 'plan'
        : route.routePanel;
  const panelKey =
    gitBoard?.instance.instanceId ??
    schedulePanel?.instance.instanceId ??
    planPanel?.instance.instanceId ??
    (activePanel ? location.href : undefined);
  const rightCollapsed = panelKey !== undefined && collapsedPanel === panelKey;
  const canDock = width >= 1120;
  const fullWindow = Boolean(panelKey && (!canDock || expandedPanel === panelKey));
  const { expectedWorkspaceId, canCreate: terminalCanCreate } = terminalWorkspaceTarget(
    sessionId,
    snapshot,
  );

  const planProjectId = snapshot?.session.id === sessionId ? snapshot?.project?.id : undefined;
  const showPlan = useCallback(
    (target: Parameters<OpenPlanPreview>[0], trigger?: HTMLButtonElement) => {
      if (busyRef.current || target.sessionId !== sessionId || !planProjectId) return false;
      const instanceId = planPreviewIdentity(target);
      planReturnLayout.current ??= { collapsed: collapsedPanel, expanded: expandedPanel };
      dispatch(actions.setDrawer(undefined));
      gitSelection.current = undefined;
      setGitBoard(undefined);
      setSchedulePanel(undefined);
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
    [collapsedPanel, dispatch, expandedPanel, planProjectId, sessionId],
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
    // Do not dismiss a Git or scheduling surface to bring up a background review.
    if (!sessionId || !reviewRunId || !reviewRevision || gitBoard || schedulePanel || gitBusy)
      return;
    const target = { sessionId, runId: reviewRunId, revision: reviewRevision };
    const id = planPreviewIdentity(target);
    if (autoPreviewedPlan.current.get(sessionId) === id) return;
    if (openPlanId === id || showPlan(target)) autoPreviewedPlan.current.set(sessionId, id);
  }, [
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

  function openGit(target?: Project, tab?: 'files' | 'history' | 'worktrees') {
    if (busyRef.current) return;
    clearPlan();
    setCollapsedPanel(undefined);
    setSchedulePanel(undefined);
    if (gitBoard && gitBoard.project === target && !tab) return;
    if (!gitBoard) setExpandedPanel(undefined);
    const instanceId = gitBoard?.instance.instanceId ?? crypto.randomUUID();
    const selectionId = crypto.randomUUID();
    gitSelection.current = selectionId;
    setGitBoard({
      instance: {
        instanceId,
        panelId: 'atelier.git',
        target: { scope: 'workspace' },
      },
      selectionId,
      project: target,
      tab,
      tree:
        target && snapshot?.project?.id === target.id && snapshot.workspace?.mode === 'linked'
          ? snapshot.workspace.id
          : undefined,
    });
  }
  function showGit(
    fallback?: Project,
    projects: readonly Project[] = [],
    tab?: 'files' | 'history' | 'worktrees',
  ) {
    if (busyRef.current) return;
    if (gitBoard && !tab) {
      setCollapsedPanel(undefined);
      return;
    }
    const saved = readGitRepositoryPreference();
    const target =
      gitBoard?.project ??
      projects.find((item) => item.id === saved && item.available) ??
      fallback;
    openGit(target, tab);
  }
  function selectGit(selectionId: string, target: Project) {
    if (gitSelection.current !== selectionId || busyRef.current) return;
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
  }
  function openSchedule(projectId: string, taskId?: string) {
    if (busyRef.current) return;
    clearPlan();
    setCollapsedPanel(undefined);
    if (gitBoard) clearGit();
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
  }
  function buildScheduleView(
    layoutActions: Pick<
      PanelViewProps,
      'expanded' | 'expandable' | 'onRequestHide' | 'onRequestExpand'
    >,
    projects: readonly Project[],
    sessions: readonly Session[],
    onOpenSession: (id: string) => void,
  ) {
    return {
      instance: schedulePanel!.instance,
      visible: true,
      ...layoutActions,
      panel: {
        projectId: schedulePanel!.projectId,
        initialTaskId: schedulePanel!.taskId,
        projects,
        sessions,
        onOpenSession,
        onDeleted: clearSchedule,
      },
    };
  }
  function openRoute(panel: RoutePanel) {
    if (!sessionId || busyRef.current) return;
    clearPlan();
    setCollapsedPanel(undefined);
    dispatch(actions.setDrawer(undefined));
    if (gitBoard) clearGit();
    if (schedulePanel) setSchedulePanel(undefined);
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
    if (!sessionId || busyRef.current) return;
    setSideChatAnchor({
      parentId: sessionId,
      anchorMessageId: messageId,
      idempotencyKey: crypto.randomUUID(),
    });
    openRoute('side-chat');
  }
  function openTerminal() {
    if (busyRef.current) return;
    if (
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
    setCollapsedPanel(panelKey);
    if (restoreFocus && activePanel === 'plan') {
      restorePlanFocus();
    } else if (restoreFocus) {
      requestAnimationFrame(() => {
        const trigger =
          activePanel === 'git'
            ? gitTrigger
            : activePanel === 'terminal'
              ? terminalTrigger
              : activePanel === 'side-chat'
                ? sideChatTrigger
                : browserTrigger;
        trigger.current?.focus({ preventScroll: true });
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
  return {
    activePanel,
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
    planPanel,
    openPlan: showPlan,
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
