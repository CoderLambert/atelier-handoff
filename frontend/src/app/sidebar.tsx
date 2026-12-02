/**
 * @file 展示工作台导航、项目与会话侧栏。
 * @implementation 采用柔和留白分区骨架（48px 顶部工具栏、主新建按钮、工作场景/工作台能力双组导航、项目会话树与极简底栏），统一托管拖拽清理信号与无障碍排序。
 * @updated 2026-12-02T03:46:00-06:00
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { FolderOpen, Plus } from 'lucide-react';
import { type Project, type RunStatus, type Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/utils';
import { useUiTranslation } from '@/i18n';
import {
  applyProjectOrder,
  moveSidebarSession,
  pinSidebarSession,
  resetSidebarGroupOrder,
  unpinSidebarSession,
  updateSidebarProjectOrder,
  updateSidebarSessionOrder,
  useSidebarPreferences,
  type DropPosition,
} from '@/features/sidebar/sidebar-preferences';
import { useActiveRuns } from '@/use-query/runs/use-active-runs';
import { getEnabledSidebarNavItems } from './navigation-registry';
import { sessionSwitchItems } from './session-switcher-model';
import { buildProjectSessionGroups, buildStandaloneSessionGroup } from './session-tree';
import { SidebarFooter, SidebarNavSection } from './sidebar-nav-section';
import { SidebarProjectGroup } from './sidebar-project-group';
import type { SessionAction } from './sidebar-session-menu';
import type { ActiveSessionDrag } from './sidebar-session-row';
import { SidebarStandaloneGroup, standaloneGroupId } from './sidebar-standalone-group';
import { SidebarToolbar } from './sidebar-toolbar';
import { useWorkspace, type View } from './store';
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

  const rawGroups = useMemo(
    () => buildProjectSessionGroups(sessions ?? [], knownProjects, filter),
    [sessions, knownProjects, filter],
  );
  const groups = useMemo(
    () => applyProjectOrder(rawGroups, prefs.projectOrder),
    [rawGroups, prefs.projectOrder],
  );
  const standalone = useMemo(
    () => buildStandaloneSessionGroup(sessions ?? [], filter),
    [sessions, filter],
  );

  const selected = view === 'chat' ? current : undefined;
  const unseenOutcomes = useWorkspace((state) => state.workspace.unseenRunOutcomes);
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

  const visibleProjectIds = useMemo(() => groups.map((group) => group.projectId), [groups]);

  const handleReorderProject = useCallback(
    (draggedId: string, targetId: string, position: DropPosition) => {
      updateSidebarProjectOrder(visibleProjectIds, draggedId, targetId, position);
    },
    [visibleProjectIds],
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

  const handlePinSession = useCallback((groupId: string, sessionId: string) => {
    pinSidebarSession(groupId, sessionId);
  }, []);

  const handleUnpinSession = useCallback((groupId: string, sessionId: string) => {
    unpinSidebarSession(groupId, sessionId);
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

  const sharedTreeProps = {
    selected,
    filter,
    treeId,
    sessionsLoaded: Boolean(sessions),
    visibleLimit: prefs.defaultVisibleSessions,
    activeSessionIds,
    activeSessionDrag,
    dragClearSeq,
    numberFormat,
    bySession,
    unseenOutcomes,
    closedBranches,
    runStatus,
    menuBoundary,
    now,
    onSession,
    onSessionAction,
    onToggleBranch: handleToggleBranch,
    onToggleListExpanded: handleToggleListExpanded,
    onSessionDragStart: setActiveSessionDrag,
    onDragEndAll: handleDragEndAll,
    onReorderSession: handleReorderSession,
    onPinSession: handlePinSession,
    onUnpinSession: handleUnpinSession,
    onMoveSession: handleMoveSession,
    onResetGroupOrder: handleResetGroupOrder,
  };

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
        <div className="history-wrap min-h-0 flex-1 overflow-auto">
          {sessionsFailed ? (
            <Button variant="ghost" onClick={onRetrySessions}>
              {t('sidebar.sessionsFailed')}
            </Button>
          ) : null}
          {!sessions && !sessionsFailed ? (
            <p className="search-empty" role="status">
              {t('sidebar.sessionsLoading')}
            </p>
          ) : null}
          {onNewStandalone ? (
            <SidebarStandaloneGroup
              {...standalone}
              {...sharedTreeProps}
              listExpanded={expandedLists.has(standaloneGroupId)}
              manualOrder={prefs.sessionOrderByGroup[standaloneGroupId]}
              closedSelection={closedProjects.get(standaloneGroupId)}
              hasClosedEntry={closedProjects.has(standaloneGroupId)}
              onNewStandalone={onNewStandalone}
              onToggleGroup={handleToggleProject}
            />
          ) : null}
          {sessions && !groups.length && !standalone.nodes.length ? (
            <div className="sidebar-empty">
              <p className="search-empty">
                {filter ? t('sidebar.noMatches') : t('sidebar.noProjectsOrSessions')}
              </p>
              {!filter ? (
                <Button variant="outline" size="sm" onClick={onProjects}>
                  <FolderOpen data-icon="inline-start" aria-hidden="true" />
                  {t('sidebar.bindProject')}
                </Button>
              ) : null}
            </div>
          ) : null}
          {groups.map((group) => (
            <SidebarProjectGroup
              key={group.projectId}
              group={group}
              activeProjectId={project?.id}
              activeProjectDragId={activeProjectDragId}
              {...sharedTreeProps}
              listExpanded={expandedLists.has(group.projectId)}
              manualOrder={prefs.sessionOrderByGroup[group.projectId]}
              closedSelection={closedProjects.get(group.projectId)}
              hasClosedEntry={closedProjects.has(group.projectId)}
              onNew={onNew}
              onNewProject={onNewProject}
              onToggleProject={handleToggleProject}
              onProjectDragStart={setActiveProjectDragId}
              onReorderProject={handleReorderProject}
            />
          ))}
        </div>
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
