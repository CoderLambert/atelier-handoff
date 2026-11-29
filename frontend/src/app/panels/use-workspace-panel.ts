/**
 * @file 编排工作区功能面板的身份、导航和焦点。
 * @implementation 管理 Git 与路由面板的打开、切换、收起、全屏和焦点；终端启动意图由显式操作产生。
 * @updated 2026-11-27T02:41:56+08:00
 */
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import type { Project, Session } from '@shared/types';
import type { Snapshot } from '@/api/types';
import type {
  PanelInstance,
  PanelViewProps,
  ProjectPanelTarget,
  WorkspacePanelTarget,
} from '@/panel-sdk';
import {
  readGitRepositoryPreference,
  rememberGitRepository,
} from '@/features/git/repository-preference';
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
  tab?: 'files' | 'worktrees';
}
interface SchedulePanelRequest {
  instance: PanelInstance<'atelier.schedule', ProjectPanelTarget>;
  projectId: string;
  taskId?: string;
}
export function useWorkspacePanel({
  sessionId,
  snapshot,
  width,
}: {
  sessionId?: string;
  snapshot?: Snapshot;
  width: number;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const route = panelLocation(location.pathname, sessionId, location.state);
  const [gitBoard, setGitBoard] = useState<GitPanelRequest>();
  const [schedulePanel, setSchedulePanel] = useState<SchedulePanelRequest>();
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
  const activePanel = gitBoard ? 'git' : schedulePanel ? 'schedule' : route.routePanel;
  const panelKey =
    gitBoard?.instance.instanceId ??
    schedulePanel?.instance.instanceId ??
    (activePanel ? location.href : undefined);
  const rightCollapsed = panelKey !== undefined && collapsedPanel === panelKey;
  const canDock = width >= 1120;
  const fullWindow = Boolean(panelKey && (!canDock || expandedPanel === panelKey));
  const { expectedWorkspaceId, canCreate: terminalCanCreate } = terminalWorkspaceTarget(
    sessionId,
    snapshot,
  );

  function openGit(target?: Project, tab?: 'files' | 'worktrees') {
    if (busyRef.current) return;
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
        target && snapshot?.project.id === target.id && snapshot.workspace?.mode === 'linked'
          ? snapshot.workspace.id
          : undefined,
    });
  }
  function showGit(fallback?: Project, projects: readonly Project[] = []) {
    if (busyRef.current) return;
    if (gitBoard) {
      setCollapsedPanel(undefined);
      return;
    }
    const saved = readGitRepositoryPreference();
    openGit(projects.find((item) => item.id === saved && item.available) ?? fallback);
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
      snapshot &&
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
    if (restoreFocus)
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
