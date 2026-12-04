/**
 * @file 展示工作台导航、项目与会话侧栏。
 * @implementation 采用 agy 风格极简分区骨架：48px 顶部工具栏、主新建按钮、双组导航、列表顶栏（级联视图控制与快速添加项目）、独立置顶区、多模式会话列表与极简底栏。
 * @updated 2026-12-02T05:06:00-06:00
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { type Project, type RunStatus, type Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/utils';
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
} from '@/features/sidebar/sidebar-preferences';
import { useActiveRuns } from '@/use-query/runs/use-active-runs';
import { getEnabledSidebarNavItems } from './navigation-registry';
import { sessionSwitchItems } from './session-switcher-model';
import { SidebarFooter, SidebarNavSection } from './sidebar-nav-section';
import { SidebarSessionList } from './sidebar-session-list';
import type { SessionAction } from './sidebar-session-menu';
import type { ActiveSessionDrag } from './sidebar-session-row';
import { SidebarToolbar } from './sidebar-toolbar';
import { SidebarListHeader } from './sidebar-view-menu';
import { actions, useAppDispatch, useWorkspace, type View } from './store';
import './sidebar.css';

const workspaceNavItems = getEnabledSidebarNavItems('workspace');
const manageNavItems = getEnabledSidebarNavItems('manage');
const collapsedWorkspaceNavItems = workspaceNavItems.filter((item) => item.id !== 'chat');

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
  onView,
  onNew,
  onNewProject,
  onNewStandalone,
  onProjects,
  onSettings,
  onOpenSwitcher,
  collapsed = false,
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
  onView: (view: View) => void;
  onNew: () => void;
  onNewProject?: (id: string) => void;
  onNewStandalone?: () => void;
  onProjects: () => void;
  onSettings: () => void;
  onOpenSwitcher?: () => void;
  collapsed?: boolean;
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
    if (collapsed) {
      setSearchOpen(false);
      setSearch('');
    } else if (searchOpen) {
      searchInput.current?.focus();
    }
  }, [collapsed, searchOpen]);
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
  const now = useMemo(() => new Date(), [sessions, activity]);

  const recentSessions = useMemo(
    () =>
      collapsed
        ? sessionSwitchItems(sessions ?? [], knownProjects, '').filter(
            (item) => item.session.status !== 'archived',
          )
        : [],
    [collapsed, sessions, knownProjects],
  );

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

  const handlePinSession = useCallback((_groupId: string, sessionId: string) => {
    pinSidebarSession(sessionId);
  }, []);

  const handleUnpinSession = useCallback((_groupId: string, sessionId: string) => {
    unpinSidebarSession(sessionId);
  }, []);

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
      className={cn('sidebar atelier-sidebar', collapsed && 'sidebar-collapsed')}
      aria-label={t('sidebar.navigation')}
      data-collapsed={collapsed}
    >
      <SidebarToolbar
        collapsed={collapsed}
        view={view}
        searchOpen={searchOpen}
        search={search}
        searchInput={searchInput}
        searchTrigger={searchTrigger}
        recentSessions={recentSessions}
        selected={selected}
        bySession={bySession}
        unseenOutcomes={unseenOutcomes}
        runStatus={runStatus}
        onSearchChange={setSearch}
        onOpenSearch={() => setSearchOpen(true)}
        onCloseSearch={closeSearch}
        onView={onView}
        onSession={onSession}
        onNew={onNew}
        onOpenSwitcher={onOpenSwitcher}
        onToggleCollapsed={onToggleCollapsed}
      />

      {!collapsed ? (
        <div className="sidebar-primary-actions">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="sidebar-new-session"
            onClick={onNew}
            aria-label={t('sidebar.newSession')}
          >
            <Plus aria-hidden="true" />
            <span>{t('sidebar.newSession')}</span>
          </Button>
        </div>
      ) : null}

      <SidebarNavSection
        workspaceItems={collapsed ? collapsedWorkspaceNavItems : workspaceNavItems}
        manageItems={manageNavItems}
        view={view}
        collapsed={collapsed}
        onView={onView}
      />

      {!collapsed ? (
        <>
          <SidebarListHeader
            prefs={prefs}
            hasUnseenOutcomes={hasUnseenOutcomes}
            onMarkAllRead={handleMarkAllRead}
            onAddProject={onProjects}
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
        </>
      ) : null}

      <SidebarFooter
        view={view}
        collapsed={collapsed}
        onProjects={onProjects}
        onSettings={onSettings}
      />
    </nav>
  );
}
