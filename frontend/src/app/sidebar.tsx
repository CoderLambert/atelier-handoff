/**
 * @file 展示工作台导航、项目与会话侧栏。
 * @implementation 采用柔和留白分区骨架（顶部工具栏、主新建按钮、注册表驱动的常驻主导航、项目会话树与极简底部系统栏），支持展开态列表与折叠态图标轨。
 * @updated 2026-12-02T02:42:00-06:00
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  MessagesSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
} from 'lucide-react';
import { type Project, type RunStatus, type Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { useActiveRuns } from '@/use-query/runs/use-active-runs';
import { getEnabledSidebarNavItems } from './navigation-registry';
import { sessionSwitchItems } from './session-switcher-model';
import {
  buildProjectSessionGroups,
  buildStandaloneSessionGroup,
  type SessionTreePagination,
} from './session-tree';
import { CollapsedSessionMenuItems } from './sidebar-collapsed-sessions';
import { SidebarFooter, SidebarNavSection } from './sidebar-nav-section';
import { SidebarProjectGroup } from './sidebar-project-group';
import { SidebarSearchBar } from './sidebar-search-bar';
import type { SessionAction } from './sidebar-session-menu';
import { SidebarStandaloneGroup, standaloneGroupId } from './sidebar-standalone-group';
import { useWorkspace, type View } from './store';
import './sidebar.css';

const primaryNavItems = getEnabledSidebarNavItems('primary');
const collapsedNavItems = primaryNavItems.filter((item) => item.id !== 'chat');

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
  const [pagination, setPagination] = useState(() => new Map<string, SessionTreePagination>());
  const [closedBranches, setClosedBranches] = useState(() => new Map<string, string | undefined>());
  const [closedProjects, setClosedProjects] = useState(() => new Map<string, string | undefined>());
  const [menuBoundary, setMenuBoundary] = useState<HTMLElement | null>(null);
  const treeId = useId();
  const filter = search.trim();
  const knownProjects = useMemo(() => {
    const map = new Map(projects?.map((entry) => [entry.id, entry]));
    if (project && !map.has(project.id)) map.set(project.id, project);
    return [...map.values()];
  }, [projects, project]);

  const groups = useMemo(
    () => buildProjectSessionGroups(sessions ?? [], knownProjects, filter),
    [sessions, knownProjects, filter],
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

  const handlePageChange = useCallback(
    (projectId: string, nextPage: number) => {
      setPagination((previous) =>
        new Map(previous).set(projectId, { filter, selected, page: nextPage }),
      );
    },
    [filter, selected],
  );

  const sharedTreeProps = {
    selected,
    filter,
    treeId,
    sessionsLoaded: Boolean(sessions),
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
    onPageChange: handlePageChange,
  };

  return (
    <nav
      ref={setMenuBoundary}
      className={cn('sidebar atelier-sidebar', collapsed && 'sidebar-collapsed')}
      aria-label={t('sidebar.navigation')}
      data-collapsed={collapsed}
    >
      <div className="sidebar-toolbar">
        {searchOpen && !collapsed ? (
          <SidebarSearchBar
            inputRef={searchInput}
            value={search}
            onChange={setSearch}
            onClose={closeSearch}
          />
        ) : collapsed ? (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="sidebar-home sidebar-icon"
                  aria-label={t('sidebar.sessionsAndProjects')}
                  aria-current={view === 'chat' ? 'page' : undefined}
                  title={t('sidebar.sessionsAndProjects')}
                >
                  <MessagesSquare aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="sidebar-session-menu sidebar-session-menu-wide"
                side="right"
                align="start"
                sideOffset={10}
                collisionPadding={12}
              >
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    className="sidebar-session-menu-item"
                    onSelect={() => onView('chat')}
                  >
                    <MessagesSquare aria-hidden="true" />
                    {t('links.chat')}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="sidebar-session-menu-item" onSelect={onProjects}>
                    <FolderOpen aria-hidden="true" />
                    {t('sidebar.workspaceSettings')}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <CollapsedSessionMenuItems
                  recentSessions={recentSessions}
                  selected={selected}
                  bySession={bySession}
                  unseenOutcomes={unseenOutcomes}
                  runStatus={runStatus}
                  onSession={onSession}
                  onOpenSwitcher={onOpenSwitcher}
                />
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="sidebar-toolbar-actions">
              <Button
                ref={searchTrigger}
                variant="ghost"
                size="icon-sm"
                className="sidebar-icon"
                aria-label={t('sidebar.search')}
                title={t('sidebar.search')}
                disabled={!onOpenSwitcher && !onToggleCollapsed}
                onClick={() => {
                  if (onOpenSwitcher) {
                    onOpenSwitcher();
                    return;
                  }
                  onToggleCollapsed?.();
                  setSearchOpen(true);
                }}
              >
                <Search aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="sidebar-icon"
                onClick={onNew}
                aria-label={t('sidebar.newSession')}
                title={t('sidebar.newSession')}
              >
                <Plus aria-hidden="true" />
              </Button>
              {onToggleCollapsed ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="sidebar-icon"
                  onClick={onToggleCollapsed}
                  aria-label={t('sidebar.expand')}
                  title={t('sidebar.expand')}
                >
                  <PanelLeftOpen aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <span className="sidebar-brand">{t('brand.name')}</span>
            <div className="sidebar-toolbar-actions">
              <Button
                ref={searchTrigger}
                variant="ghost"
                size="icon-sm"
                className="sidebar-icon"
                aria-label={t('sidebar.search')}
                title={t('sidebar.search')}
                onClick={() => setSearchOpen(true)}
              >
                <Search aria-hidden="true" />
              </Button>
              {onToggleCollapsed ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="sidebar-icon"
                  onClick={onToggleCollapsed}
                  aria-label={t('sidebar.collapse')}
                  title={t('sidebar.collapse')}
                >
                  <PanelLeftClose aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>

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
        items={collapsed ? collapsedNavItems : primaryNavItems}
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
              pagination={pagination.get(standaloneGroupId)}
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
              {...sharedTreeProps}
              pagination={pagination.get(group.projectId)}
              closedSelection={closedProjects.get(group.projectId)}
              hasClosedEntry={closedProjects.has(group.projectId)}
              onNew={onNew}
              onNewProject={onNewProject}
              onToggleProject={handleToggleProject}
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
