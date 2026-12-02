/**
 * @file 渲染侧栏会话列表区域，统一编排置顶会话模块及按项目、按任务处理状态与不分组三种视图。
 * @implementation 隔离置顶区拆分去重、历史运行状态融合、平铺切片、项目副标题解析与空状态交互，保持 sidebar.tsx 精简聚焦于导航与顶层状态。
 * @updated 2026-12-02T06:12:00-06:00
 */
import { useCallback, useMemo } from 'react';
import { AnimatePresence, LayoutGroup } from 'motion/react';
import { FolderOpen, RotateCcw } from 'lucide-react';
import type { Project, Run, RunStatus, Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';
import {
  clearSidebarFilters,
  hasActiveSidebarFilters,
  sliceVisibleSessionNodes,
  sortProjectGroups,
  sortSessionNodes,
  type DropPosition,
  type SidebarPreferences,
} from '@/features/sidebar/sidebar-preferences';
import { useRuns } from '@/use-query/runs/use-runs';
import {
  buildFlatSessionTree,
  buildProjectSessionGroups,
  buildStandaloneSessionGroup,
  buildStatusSessionGroups,
  buildPinnedSessionNodes,
  type SessionFilterCriteria,
} from './session-tree';
import { pinnedGroupId, SidebarPinnedGroup } from './sidebar-pinned-group';
import { SidebarProjectGroup } from './sidebar-project-group';
import { SidebarSessionGroupBody } from './sidebar-session-group-body';
import type { SessionAction } from './sidebar-session-menu';
import type { ActiveSessionDrag, SessionProjectSubtitle } from './sidebar-session-row';
import { SidebarStandaloneGroup, standaloneGroupId } from './sidebar-standalone-group';
import { SidebarStatusGroup, statusGroupId } from './sidebar-status-group';

const flatGroupId = 'all';

export interface SidebarSessionListProps {
  readonly prefs: SidebarPreferences;
  readonly project?: Project;
  readonly knownProjects: readonly Project[];
  readonly sessions?: readonly Session[];
  readonly sessionsFailed: boolean;
  readonly selected: string | undefined;
  readonly filter: string;
  readonly treeId: string;
  readonly numberFormat: Intl.NumberFormat;
  readonly bySession: ReadonlyMap<string, Run>;
  readonly activeSessionIds: ReadonlySet<string>;
  readonly unseenOutcomes: Readonly<Record<string, RunStatus | undefined>>;
  readonly expandedLists: ReadonlySet<string>;
  readonly closedBranches: ReadonlyMap<string, string | undefined>;
  readonly closedProjects: ReadonlyMap<string, string | undefined>;
  readonly runStatus: Readonly<Partial<Record<RunStatus | 'idle', string>>>;
  readonly menuBoundary: HTMLElement | null;
  readonly now: Date;
  readonly activeProjectDragId: string | null;
  readonly activeSessionDrag: ActiveSessionDrag | null;
  readonly dragClearSeq: number;
  readonly onRetrySessions: () => void;
  readonly onProjects: () => void;
  readonly onNew: () => void;
  readonly onNewProject?: (id: string) => void;
  readonly onNewStandalone?: () => void;
  readonly onSession: (id: string) => void;
  readonly onSessionAction?: (type: SessionAction, session: Session) => void;
  readonly onToggleBranch: (sessionId: string, expanded: boolean) => void;
  readonly onToggleProject: (projectId: string, expanded: boolean) => void;
  readonly onToggleListExpanded: (groupId: string) => void;
  readonly onProjectDragStart: (projectId: string) => void;
  readonly onSessionDragStart: (drag: ActiveSessionDrag) => void;
  readonly onDragEndAll: () => void;
  readonly onReorderProject: (
    visibleProjectIds: readonly string[],
    draggedId: string,
    targetId: string,
    position: DropPosition,
  ) => void;
  readonly onReorderPinned: (
    visiblePinnedIds: readonly string[],
    draggedId: string,
    targetId: string,
    position: DropPosition,
  ) => void;
  readonly onMovePinned: (
    visiblePinnedIds: readonly string[],
    sessionId: string,
    direction: 'up' | 'down',
  ) => void;
  readonly onReorderSession: (
    groupId: string,
    visibleRootIds: readonly string[],
    draggedId: string,
    targetId: string,
    position: DropPosition,
  ) => void;
  readonly onPinSession: (groupId: string, sessionId: string) => void;
  readonly onUnpinSession: (groupId: string, sessionId: string) => void;
  readonly onMoveSession: (
    groupId: string,
    visibleRootIds: readonly string[],
    sessionId: string,
    direction: 'up' | 'down',
  ) => void;
  readonly onResetGroupOrder: (groupId: string) => void;
}

export function SidebarSessionList(props: SidebarSessionListProps) {
  const {
    prefs,
    project,
    knownProjects,
    sessions,
    sessionsFailed,
    selected,
    filter,
    treeId,
    numberFormat,
    bySession,
    activeSessionIds,
    unseenOutcomes,
    expandedLists,
    closedBranches,
    closedProjects,
    runStatus,
    menuBoundary,
    now,
    activeProjectDragId,
    activeSessionDrag,
    dragClearSeq,
    onRetrySessions,
    onProjects,
    onNew,
    onNewProject,
    onNewStandalone,
    onSession,
    onSessionAction,
    onToggleBranch,
    onToggleProject,
    onToggleListExpanded,
    onProjectDragStart,
    onSessionDragStart,
    onDragEndAll,
    onReorderProject,
    onReorderPinned,
    onMovePinned,
    onReorderSession,
    onPinSession,
    onUnpinSession,
    onMoveSession,
    onResetGroupOrder,
  } = props;
  const { t, locale } = useUiTranslation('navigation');
  const filtersActive = hasActiveSidebarFilters(prefs);
  const projectsById = useMemo(
    () => new Map(knownProjects.map((entry) => [entry.id, entry])),
    [knownProjects],
  );

  // Only query recent run history when grouping by status so project view stays zero-overhead.
  const recentRuns = useRuns(
    prefs.groupBy === 'status'
      ? { projectId: '', sessionId: '', status: '', limit: 500, offset: 0 }
      : undefined,
  );
  const runStatusBySession = useMemo(() => {
    const map = new Map<string, RunStatus>();
    for (const run of recentRuns.data?.items ?? []) {
      if (!map.has(run.sessionId)) map.set(run.sessionId, run.status);
    }
    for (const [sessionId, run] of bySession) map.set(sessionId, run.status);
    return map;
  }, [recentRuns.data?.items, bySession]);

  const filterCriteria = useMemo<SessionFilterCriteria>(
    () => ({
      running: prefs.filters.running,
      unread: prefs.filters.unread,
      scheduled: prefs.filters.scheduled,
      archivedOnly: prefs.archivedOnly,
      activeSessionIds,
      runStatusBySession,
      unseenOutcomes,
      selectedSessionId: selected,
    }),
    [
      prefs.filters,
      prefs.archivedOnly,
      activeSessionIds,
      runStatusBySession,
      unseenOutcomes,
      selected,
    ],
  );

  const pinnedIds = useMemo(() => new Set(prefs.pinnedSessionIds), [prefs.pinnedSessionIds]);
  const pinnedNodes = useMemo(
    () =>
      buildPinnedSessionNodes(
        sessions ?? [],
        knownProjects,
        prefs.pinnedSessionIds,
        filter,
        filterCriteria,
      ),
    [sessions, knownProjects, prefs.pinnedSessionIds, filter, filterCriteria],
  );

  const rawGroups = useMemo(
    () =>
      prefs.groupBy === 'project'
        ? buildProjectSessionGroups(sessions ?? [], knownProjects, filter, filterCriteria)
        : [],
    [prefs.groupBy, sessions, knownProjects, filter, filterCriteria],
  );
  const groups = useMemo(
    () =>
      sortProjectGroups(rawGroups, {
        projectSort: prefs.projectSort,
        projectOrder: prefs.projectOrder,
        locale,
      }),
    [rawGroups, prefs.projectSort, prefs.projectOrder, locale],
  );
  const visibleProjectIds = useMemo(() => groups.map((group) => group.projectId), [groups]);

  const standalone = useMemo(
    () =>
      prefs.groupBy === 'project'
        ? buildStandaloneSessionGroup(sessions ?? [], filter, filterCriteria)
        : { nodes: [], sessionCount: 0, archivedCount: 0 },
    [prefs.groupBy, sessions, filter, filterCriteria],
  );

  const statusGroups = useMemo(
    () =>
      prefs.groupBy === 'status'
        ? buildStatusSessionGroups(sessions ?? [], knownProjects, filter, filterCriteria)
        : [],
    [prefs.groupBy, sessions, knownProjects, filter, filterCriteria],
  );

  const flatManualOrder = prefs.sessionOrderByGroup[flatGroupId];
  const flatOrderedNodes = useMemo(() => {
    if (prefs.groupBy !== 'none') return [];
    const base = buildFlatSessionTree(sessions ?? [], knownProjects, filter, filterCriteria);
    return sortSessionNodes(base, {
      sortBy: prefs.sessionSort,
      manualOrder: flatManualOrder,
      autoPinActive: prefs.autoPinActive,
      activeSessionIds,
      selected,
      locale,
    });
  }, [
    prefs.groupBy,
    sessions,
    knownProjects,
    filter,
    filterCriteria,
    prefs.sessionSort,
    flatManualOrder,
    prefs.autoPinActive,
    activeSessionIds,
    selected,
    locale,
  ]);

  const flatSlice = useMemo(
    () =>
      sliceVisibleSessionNodes(flatOrderedNodes, {
        limit: prefs.defaultVisibleSessions,
        showAll: prefs.showAllSessions,
        expanded: expandedLists.has(flatGroupId),
        filter,
        selected,
        activeSessionIds,
        manualOrder: prefs.sessionSort === 'manual' ? flatManualOrder : undefined,
      }),
    [
      flatOrderedNodes,
      prefs.defaultVisibleSessions,
      prefs.showAllSessions,
      expandedLists,
      filter,
      selected,
      activeSessionIds,
      prefs.sessionSort,
      flatManualOrder,
    ],
  );
  const flatRootIds = useMemo(() => flatOrderedNodes.map((n) => n.session.id), [flatOrderedNodes]);
  const flatManualSet = useMemo(
    () => (prefs.sessionSort === 'manual' ? new Set(flatManualOrder ?? []) : new Set<string>()),
    [prefs.sessionSort, flatManualOrder],
  );

  const resolveProjectSubtitle = useCallback(
    (session: Session): SessionProjectSubtitle | undefined => {
      if (!prefs.showProjectSubtitle) return undefined;
      if (session.projectId === null) {
        return { label: t('sidebar.standaloneSessions'), standalone: true };
      }
      const matched = projectsById.get(session.projectId);
      return {
        label: matched?.name ?? t('sidebar.unavailableProject', { id: session.projectId }),
        standalone: false,
      };
    },
    [prefs.showProjectSubtitle, projectsById, t],
  );

  const handleReorderProject = useCallback(
    (draggedId: string, targetId: string, position: DropPosition) => {
      onReorderProject(visibleProjectIds, draggedId, targetId, position);
    },
    [onReorderProject, visibleProjectIds],
  );

  const sharedTreeProps = {
    selected,
    filter,
    treeId,
    sessionsLoaded: Boolean(sessions),
    visibleLimit: prefs.defaultVisibleSessions,
    showAllSessions: prefs.showAllSessions,
    sessionSort: prefs.sessionSort,
    autoPinActive: prefs.autoPinActive,
    showRelativeTime: prefs.showRelativeTime,
    pinnedIds,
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
    onToggleBranch,
    onToggleListExpanded,
    onSessionDragStart,
    onDragEndAll,
    onReorderSession,
    onPinSession,
    onUnpinSession,
    onMoveSession,
    onResetGroupOrder,
  };

  const isListEmpty =
    Boolean(sessions) &&
    !pinnedNodes.length &&
    (prefs.groupBy === 'project'
      ? !groups.length && !standalone.nodes.length
      : prefs.groupBy === 'status'
        ? !statusGroups.length
        : !flatOrderedNodes.length);

  return (
    <LayoutGroup id={`${treeId}-list`}>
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

        <AnimatePresence initial={false}>
          {pinnedNodes.length > 0 ? (
            <SidebarPinnedGroup
              key="pinned-section"
              nodes={pinnedNodes}
              selected={selected}
              filter={filter}
              treeId={treeId}
              showRelativeTime={prefs.showRelativeTime}
              resolveProjectSubtitle={resolveProjectSubtitle}
              activeSessionDrag={activeSessionDrag}
              dragClearSeq={dragClearSeq}
              closedSelection={closedProjects.get(pinnedGroupId)}
              hasClosedEntry={closedProjects.has(pinnedGroupId)}
              numberFormat={numberFormat}
              bySession={bySession}
              unseenOutcomes={unseenOutcomes}
              closedBranches={closedBranches}
              runStatus={runStatus}
              menuBoundary={menuBoundary}
              now={now}
              onSession={onSession}
              onSessionAction={onSessionAction}
              onToggleGroup={onToggleProject}
              onToggleBranch={onToggleBranch}
              onSessionDragStart={onSessionDragStart}
              onDragEndAll={onDragEndAll}
              onReorderPinned={onReorderPinned}
              onUnpinSession={(sessionId) => onUnpinSession(pinnedGroupId, sessionId)}
              onMovePinned={onMovePinned}
            />
          ) : null}
        </AnimatePresence>

        {prefs.groupBy === 'project' ? (
          <>
            {onNewStandalone ? (
              <SidebarStandaloneGroup
                {...standalone}
                {...sharedTreeProps}
                hasActiveFilters={filtersActive}
                listExpanded={expandedLists.has(standaloneGroupId)}
                manualOrder={prefs.sessionOrderByGroup[standaloneGroupId]}
                closedSelection={closedProjects.get(standaloneGroupId)}
                hasClosedEntry={closedProjects.has(standaloneGroupId)}
                onNewStandalone={onNewStandalone}
                onToggleGroup={onToggleProject}
              />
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
                onToggleProject={onToggleProject}
                onProjectDragStart={onProjectDragStart}
                onReorderProject={handleReorderProject}
              />
            ))}
          </>
        ) : null}

        {prefs.groupBy === 'status'
          ? statusGroups.map((group) => {
              const id = statusGroupId(group.statusKey);
              return (
                <SidebarStatusGroup
                  key={group.statusKey}
                  group={group}
                  {...sharedTreeProps}
                  resolveProjectSubtitle={resolveProjectSubtitle}
                  listExpanded={expandedLists.has(id)}
                  manualOrder={prefs.sessionOrderByGroup[id]}
                  closedSelection={closedProjects.get(id)}
                  hasClosedEntry={closedProjects.has(id)}
                  onToggleGroup={onToggleProject}
                />
              );
            })
          : null}

        {prefs.groupBy === 'none' && flatOrderedNodes.length > 0 ? (
          <SidebarSessionGroupBody
            groupId={flatGroupId}
            groupDomId={`${treeId}-flat`}
            title={t('sidebar.sectionConversations')}
            expanded
            flat
            visibleNodes={flatSlice.visibleNodes}
            visibleRootIds={flatRootIds}
            hiddenCount={flatSlice.hiddenCount}
            canCollapse={flatSlice.canCollapse}
            overflowSelectedId={flatSlice.overflowSelectedId}
            selectedPath={flatSlice.selectedPath}
            pinnedIds={pinnedIds}
            manualSet={flatManualSet}
            hasManualOrder={prefs.sessionSort === 'manual' && Boolean(flatManualOrder?.length)}
            showRelativeTime={prefs.showRelativeTime}
            resolveProjectSubtitle={resolveProjectSubtitle}
            activeSessionDrag={activeSessionDrag}
            dragClearSeq={dragClearSeq}
            selected={selected}
            filter={filter}
            treeId={treeId}
            numberFormat={numberFormat}
            bySession={bySession}
            unseenOutcomes={unseenOutcomes}
            closedBranches={closedBranches}
            runStatus={runStatus}
            menuBoundary={menuBoundary}
            now={now}
            onSession={onSession}
            onSessionAction={onSessionAction}
            onToggleBranch={onToggleBranch}
            onToggleListExpanded={onToggleListExpanded}
            onSessionDragStart={onSessionDragStart}
            onDragEndAll={onDragEndAll}
            onReorderSession={onReorderSession}
            onPinSession={onPinSession}
            onUnpinSession={onUnpinSession}
            onMoveSession={onMoveSession}
            onResetGroupOrder={onResetGroupOrder}
          />
        ) : null}

        {isListEmpty ? (
          <div className="sidebar-empty">
            <p className="search-empty">
              {filter || filtersActive ? t('sidebar.noMatches') : t('sidebar.noProjectsOrSessions')}
            </p>
            {filtersActive ? (
              <Button variant="outline" size="sm" onClick={clearSidebarFilters}>
                <RotateCcw data-icon="inline-start" aria-hidden="true" />
                {t('sidebar.view.clearFilters')}
              </Button>
            ) : !filter ? (
              <Button variant="outline" size="sm" onClick={onProjects}>
                <FolderOpen data-icon="inline-start" aria-hidden="true" />
                {t('sidebar.bindProject')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </LayoutGroup>
  );
}
