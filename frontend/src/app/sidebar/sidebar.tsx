/**
 * @file 展示对话场景专属的项目与会话二级抽屉。
 * @implementation 将项目选择与视图控制放入单行标题区，新建和搜索位于列表上方，置顶和其他分组共享会话树动作。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { type Project, type RunStatus, type Session } from '@shared/types';
import { useUiTranslation } from '@/i18n';
import {
  moveSidebarPinnedSession,
  moveSidebarSession,
  pinSidebarSession,
  resetSidebarGroupOrder,
  unpinSidebarSession,
  updateSidebarPinnedOrder,
  updateSidebarProjectOrder,
  updateSidebarSessionOrder,
  useSidebarPreferences,
  type DropPosition,
} from '@features/sidebar';
import { useActiveRuns } from '@/use-query/runs/use-active-runs';
import { SidebarFooter } from './nav-section';
import { SidebarSessionList } from './session-list';
import type { SessionAction } from './session-menu';
import type { ActiveSessionDrag } from './session-row';
import { SidebarToolbar } from './toolbar';
import { SidebarViewMenu } from './view-menu';
import { LazyPluginSlotHost } from '../plugins';
import { actions, useAppDispatch, useWorkspace, type View } from '../store';
import './sidebar.css';

export function Sidebar({
  project,
  current,
  view,
  projects,
  sessions,
  sessionsFailed,
  onRetrySessions,
  onSession,
  onSessionAction,
  onNew,
  onNewProject,
  onNewStandalone,
  onProjects,
  onToggleCollapsed,
}: {
  project?: Project;
  current?: string;
  view: View;
  projects?: readonly Project[];
  sessions?: readonly Session[];
  sessionsFailed: boolean;
  onRetrySessions: () => void;
  onSession: (id: string) => void;
  onSessionAction?: (type: SessionAction, session: Session) => void;
  onNew: () => void;
  onNewProject?: (id: string) => void;
  onNewStandalone?: () => void;
  onProjects: () => void;
  onToggleCollapsed?: () => void;
}) {
  const { t, locale } = useUiTranslation('navigation');
  const dispatch = useAppDispatch();
  const prefs = useSidebarPreferences();
  const numberFormat = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const runStatus = useMemo<Partial<Record<RunStatus | 'idle', string>>>(
    () => ({
      queued: t('status.queued'),
      running: t('status.running'),
      awaiting_permission: t('status.awaitingPermission'),
      stopping: t('status.stopping'),
      idle: t('status.idle'),
      completed: t('status.completed'),
      failed: t('status.failed'),
      interrupted: t('status.interrupted'),
      stopped: t('status.stopped'),
    }),
    [t],
  );
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (searchOpen) {
      searchInput.current?.focus();
    }
  }, [searchOpen]);
  const closeSearch = useCallback(() => {
    setSearch('');
    setSearchOpen(false);
    requestAnimationFrame(() => searchTrigger.current?.focus());
  }, []);
  const [expandedLists, setExpandedLists] = useState(() => new Set<string>());
  const [closedBranches, setClosedBranches] = useState(() => new Map<string, string | undefined>());
  const [closedProjects, setClosedProjects] = useState(() => new Map<string, string | undefined>());
  const [menuBoundary, setMenuBoundary] = useState<HTMLElement | null>(null);
  const [activeProjectDragId, setActiveProjectDragId] = useState<string | null>(null);
  const [activeSessionDrag, setActiveSessionDrag] = useState<ActiveSessionDrag | null>(null);
  const [dragClearSeq, setDragClearSeq] = useState(0);
  const treeId = useId();
  const filter = search.trim();
  const knownProjects = useMemo(() => {
    const map = new Map(projects?.map((entry) => [entry.id, entry]));
    if (project && !map.has(project.id)) map.set(project.id, project);
    return [...map.values()];
  }, [projects, project]);

  const selected = view === 'chat' ? current : undefined;
  const unseenOutcomes = useWorkspace((state) => state.workspace.unseenRunOutcomes);
  const hasUnseenOutcomes = useMemo(
    () =>
      Object.entries(unseenOutcomes).some(
        ([sessionId, outcome]) => Boolean(outcome) && sessionId !== selected,
      ),
    [unseenOutcomes, selected],
  );
  const activity = useActiveRuns();
  const bySession = useMemo(
    () =>
      new Map(
        activity.flatMap((query) => query.data?.items ?? []).map((run) => [run.sessionId, run]),
      ),
    [activity],
  );
  const activeSessionIds = useMemo(() => new Set(bySession.keys()), [bySession]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleMarkAllRead = useCallback(() => {
    dispatch(actions.acknowledgeAllRunOutcomes());
  }, [dispatch]);

  const handleDragEndAll = useCallback(() => {
    setActiveProjectDragId(null);
    setActiveSessionDrag(null);
    setDragClearSeq((seq) => seq + 1);
  }, []);

  const handleToggleBranch = useCallback(
    (sessionId: string, expanded: boolean) => {
      setClosedBranches((previous) => {
        const next = new Map(previous);
        if (expanded) next.set(sessionId, selected);
        else next.delete(sessionId);
        return next;
      });
    },
    [selected],
  );

  const handleToggleProject = useCallback(
    (projectId: string, expanded: boolean) => {
      setClosedProjects((previous) => {
        const next = new Map(previous);
        if (expanded) next.set(projectId, selected);
        else next.delete(projectId);
        return next;
      });
    },
    [selected],
  );

  const handleToggleListExpanded = useCallback((groupId: string) => {
    setExpandedLists((previous) => {
      const next = new Set(previous);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }, []);

  const handleReorderProject = useCallback(
    (
      visibleProjectIds: readonly string[],
      draggedId: string,
      targetId: string,
      position: DropPosition,
    ) => {
      updateSidebarProjectOrder(visibleProjectIds, draggedId, targetId, position);
    },
    [],
  );

  const handleReorderPinned = useCallback(
    (
      visiblePinnedIds: readonly string[],
      draggedId: string,
      targetId: string,
      position: DropPosition,
    ) => {
      updateSidebarPinnedOrder(visiblePinnedIds, draggedId, targetId, position);
    },
    [],
  );

  const handleMovePinned = useCallback(
    (visiblePinnedIds: readonly string[], sessionId: string, direction: 'up' | 'down') => {
      moveSidebarPinnedSession(visiblePinnedIds, sessionId, direction);
    },
    [],
  );

  const handleReorderSession = useCallback(
    (
      groupId: string,
      visibleRootIds: readonly string[],
      draggedId: string,
      targetId: string,
      position: DropPosition,
    ) => {
      updateSidebarSessionOrder(groupId, visibleRootIds, draggedId, targetId, position);
    },
    [],
  );

  const restoreMovedSessionFocus = useCallback(
    (sessionId: string) => {
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        menuBoundary
          ?.querySelector<HTMLButtonElement>(
            `[data-session-node="${CSS.escape(sessionId)}"] > .history-node-row > .history-item`,
          )
          ?.focus();
      });
    },
    [menuBoundary],
  );

  const handlePinSession = useCallback(
    (_groupId: string, sessionId: string) => {
      pinSidebarSession(sessionId);
      restoreMovedSessionFocus(sessionId);
    },
    [restoreMovedSessionFocus],
  );

  const handleUnpinSession = useCallback(
    (_groupId: string, sessionId: string) => {
      unpinSidebarSession(sessionId);
      restoreMovedSessionFocus(sessionId);
    },
    [restoreMovedSessionFocus],
  );

  const handleMoveSession = useCallback(
    (
      groupId: string,
      visibleRootIds: readonly string[],
      sessionId: string,
      direction: 'up' | 'down',
    ) => {
      moveSidebarSession(groupId, visibleRootIds, sessionId, direction);
    },
    [],
  );

  const handleResetGroupOrder = useCallback((groupId: string) => {
    resetSidebarGroupOrder(groupId);
  }, []);

  return (
    <nav
      ref={setMenuBoundary}
      className="sidebar atelier-sidebar"
      aria-label={t('sidebar.navigation')}
    >
      <SidebarToolbar
        searchOpen={searchOpen}
        search={search}
        searchInput={searchInput}
        searchTrigger={searchTrigger}
        projectName={project?.name}
        viewControl={
          <SidebarViewMenu
            prefs={prefs}
            hasUnseenOutcomes={hasUnseenOutcomes}
            onMarkAllRead={handleMarkAllRead}
          />
        }
        onSearchChange={setSearch}
        onOpenSearch={() => setSearchOpen(true)}
        onCloseSearch={closeSearch}
        onNew={onNew}
        onProjects={onProjects}
        onToggleCollapsed={onToggleCollapsed}
      />
      <SidebarSessionList
        prefs={prefs}
        project={project}
        knownProjects={knownProjects}
        sessions={sessions}
        sessionsFailed={sessionsFailed}
        selected={selected}
        filter={filter}
        treeId={treeId}
        numberFormat={numberFormat}
        bySession={bySession}
        activeSessionIds={activeSessionIds}
        unseenOutcomes={unseenOutcomes}
        expandedLists={expandedLists}
        closedBranches={closedBranches}
        closedProjects={closedProjects}
        runStatus={runStatus}
        menuBoundary={menuBoundary}
        now={now}
        activeProjectDragId={activeProjectDragId}
        activeSessionDrag={activeSessionDrag}
        dragClearSeq={dragClearSeq}
        onRetrySessions={onRetrySessions}
        onProjects={onProjects}
        onNew={onNew}
        onNewProject={onNewProject}
        onNewStandalone={onNewStandalone}
        onSession={onSession}
        onSessionAction={onSessionAction}
        onToggleBranch={handleToggleBranch}
        onToggleProject={handleToggleProject}
        onToggleListExpanded={handleToggleListExpanded}
        onProjectDragStart={setActiveProjectDragId}
        onSessionDragStart={setActiveSessionDrag}
        onDragEndAll={handleDragEndAll}
        onReorderProject={handleReorderProject}
        onReorderPinned={handleReorderPinned}
        onMovePinned={handleMovePinned}
        onReorderSession={handleReorderSession}
        onPinSession={handlePinSession}
        onUnpinSession={handleUnpinSession}
        onMoveSession={handleMoveSession}
        onResetGroupOrder={handleResetGroupOrder}
      />
      <LazyPluginSlotHost slotId="sidebar-section" projectId={project?.id ?? null} />
      <SidebarFooter onProjects={onProjects} />
    </nav>
  );
}
