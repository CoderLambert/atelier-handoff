/**
 * @file 记忆化渲染侧栏单个项目分组及其标题拖拽控制。
 * @implementation 活跃项目的时间排序增加日期标题，保留项目拖拽、折叠与排序选择。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { memo, useEffect, useMemo, useState, type DragEvent } from 'react';
import type { Transition } from 'motion/react';
import * as m from 'motion/react-m';
import { ChevronDown, ChevronRight, FolderOpen, Plus } from 'lucide-react';
import type { Run, RunStatus, Session } from '@shared/types';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import {
  sliceVisibleSessionNodes,
  sortSessionNodes,
  type DropPosition,
  type SidebarSessionSort,
} from '@features/sidebar';
import type { ProjectSessionGroup } from '../session/tree';
import { SidebarSessionGroupBody } from './session-group-body';
import type { SessionAction } from './session-menu';
import type { ActiveSessionDrag } from './session-row';
import { AppTooltip } from '@components/ui/tooltip';

const PROJECT_DRAG_MIME = 'application/x-atelier-project';
const GROUP_LAYOUT_TRANSITION: Transition = {
  layout: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
};

export interface SidebarProjectGroupProps {
  readonly group: ProjectSessionGroup;
  readonly selected: string | undefined;
  readonly filter: string;
  readonly treeId: string;
  readonly activeProjectId: string | undefined;
  readonly sessionsLoaded: boolean;
  readonly visibleLimit: number;
  readonly showAllSessions: boolean;
  readonly sessionSort: SidebarSessionSort;
  readonly autoPinActive: boolean;
  readonly showRelativeTime: boolean;
  readonly pinnedIds: ReadonlySet<string>;
  readonly listExpanded: boolean;
  readonly manualOrder: readonly string[] | undefined;
  readonly activeSessionIds: ReadonlySet<string>;
  readonly activeProjectDragId: string | null;
  readonly activeSessionDrag: ActiveSessionDrag | null;
  readonly dragClearSeq: number;
  readonly layoutDependency?: string;
  readonly closedSelection: string | undefined;
  readonly hasClosedEntry: boolean;
  readonly numberFormat: Intl.NumberFormat;
  readonly bySession: ReadonlyMap<string, Run>;
  readonly unseenOutcomes: Readonly<Record<string, RunStatus | undefined>>;
  readonly closedBranches: ReadonlyMap<string, string | undefined>;
  readonly runStatus: Readonly<Partial<Record<RunStatus | 'idle', string>>>;
  readonly menuBoundary: HTMLElement | null;
  readonly now: Date;
  readonly onSession: (id: string) => void;
  readonly onSessionAction?: (type: SessionAction, session: Session) => void;
  readonly onNew: () => void;
  readonly onNewProject?: (projectId: string) => void;
  readonly onToggleProject: (projectId: string, expanded: boolean) => void;
  readonly onToggleBranch: (sessionId: string, expanded: boolean) => void;
  readonly onToggleListExpanded: (groupId: string) => void;
  readonly onProjectDragStart: (projectId: string) => void;
  readonly onSessionDragStart: (drag: ActiveSessionDrag) => void;
  readonly onDragEndAll: () => void;
  readonly onReorderProject: (draggedId: string, targetId: string, position: DropPosition) => void;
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

export const SidebarProjectGroup = memo(function SidebarProjectGroup({
  group,
  selected,
  filter,
  treeId,
  activeProjectId,
  sessionsLoaded,
  visibleLimit,
  showAllSessions,
  sessionSort,
  autoPinActive,
  showRelativeTime,
  pinnedIds,
  listExpanded,
  manualOrder,
  activeSessionIds,
  activeProjectDragId,
  activeSessionDrag,
  dragClearSeq,
  layoutDependency,
  closedSelection,
  hasClosedEntry,
  numberFormat,
  bySession,
  unseenOutcomes,
  closedBranches,
  runStatus,
  menuBoundary,
  now,
  onSession,
  onSessionAction,
  onNew,
  onNewProject,
  onToggleProject,
  onToggleBranch,
  onToggleListExpanded,
  onProjectDragStart,
  onSessionDragStart,
  onDragEndAll,
  onReorderProject,
  onReorderSession,
  onPinSession,
  onUnpinSession,
  onMoveSession,
  onResetGroupOrder,
}: SidebarProjectGroupProps) {
  const { t, locale } = useUiTranslation('navigation');
  const [dragging, setDragging] = useState(false);
  const [dropPosition, setDropPosition] = useState<DropPosition | null>(null);

  useEffect(() => {
    setDragging(false);
    setDropPosition(null);
  }, [dragClearSeq]);

  const orderedNodes = useMemo(
    () =>
      sortSessionNodes(group.nodes, {
        sortBy: sessionSort,
        manualOrder,
        autoPinActive,
        activeSessionIds,
        selected,
        locale,
      }),
    [group.nodes, sessionSort, manualOrder, autoPinActive, activeSessionIds, selected, locale],
  );
  const manualSet = useMemo(
    () => (sessionSort === 'manual' ? new Set(manualOrder ?? []) : new Set<string>()),
    [sessionSort, manualOrder],
  );
  const { visibleNodes, hiddenCount, selectedPath, canCollapse, overflowSelectedId } = useMemo(
    () =>
      sliceVisibleSessionNodes(orderedNodes, {
        limit: visibleLimit,
        showAll: showAllSessions,
        expanded: listExpanded,
        filter,
        selected,
        activeSessionIds,
        manualOrder: sessionSort === 'manual' ? manualOrder : undefined,
      }),
    [
      orderedNodes,
      visibleLimit,
      showAllSessions,
      listExpanded,
      filter,
      selected,
      activeSessionIds,
      sessionSort,
      manualOrder,
    ],
  );
  const visibleRootIds = useMemo(() => orderedNodes.map((node) => node.session.id), [orderedNodes]);

  const revealSelected = selectedPath.length > 0 && closedSelection !== selected;
  const expanded = Boolean(filter) || revealSelected || !hasClosedEntry;
  const projectTitle =
    group.project?.name ?? t('sidebar.unavailableProject', { id: group.projectId });
  const groupDomId = `${treeId}-project-${group.projectId}`;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const canCreate =
    group.project?.available && (onNewProject || activeProjectId === group.projectId);
  const canDragProject = !filter;
  const isActiveProject = activeProjectId === group.projectId;
  const dateSort =
    isActiveProject &&
    !filter &&
    !autoPinActive &&
    (sessionSort === 'created' || sessionSort === 'updated')
      ? sessionSort
      : undefined;

  const handleProjectDragStart = (event: DragEvent<HTMLDivElement>) => {
    if (!canDragProject) return;
    onProjectDragStart(group.projectId);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(PROJECT_DRAG_MIME, group.projectId);
    event.dataTransfer.setData('text/plain', projectTitle);
    setDragging(true);
  };

  const handleProjectDragOver = (event: DragEvent<HTMLElement>) => {
    if (!canDragProject || !activeProjectDragId || activeProjectDragId === group.projectId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const pos: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    if (pos !== dropPosition) setDropPosition(pos);
  };

  const handleProjectDragLeave = (event: DragEvent<HTMLElement>) => {
    const related = event.relatedTarget;
    if (!(related instanceof Node) || !event.currentTarget.contains(related)) {
      setDropPosition(null);
    }
  };

  const handleProjectDrop = (event: DragEvent<HTMLElement>) => {
    setDropPosition(null);
    if (!canDragProject || !activeProjectDragId || activeProjectDragId === group.projectId) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const pos: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    const draggedId = activeProjectDragId;
    onDragEndAll();
    onReorderProject(draggedId, group.projectId, pos);
  };

  const handleProjectDragEnd = () => {
    onDragEndAll();
    setDragging(false);
    setDropPosition(null);
  };

  const beforeList = (
    <>
      {group.project && !group.project.available ? (
        <p className="sidebar-project-empty">{t('sidebar.projectUnavailable')}</p>
      ) : null}
      {!group.nodes.length && sessionsLoaded ? (
        <p className="sidebar-project-empty">{t('sidebar.noSessions')}</p>
      ) : null}
    </>
  );

  return (
    <m.section
      layout={dragging ? false : 'position'}
      layoutDependency={layoutDependency}
      transition={GROUP_LAYOUT_TRANSITION}
      className="sidebar-project"
      data-project-id={group.projectId}
      data-active-project={isActiveProject || undefined}
      data-dragging={dragging || undefined}
      data-drop-position={dropPosition ?? undefined}
      aria-label={projectTitle}
      onDragOver={canDragProject ? handleProjectDragOver : undefined}
      onDragLeave={canDragProject ? handleProjectDragLeave : undefined}
      onDrop={canDragProject ? handleProjectDrop : undefined}
    >
      <div
        className="sidebar-project-heading"
        draggable={canDragProject}
        onDragStart={canDragProject ? handleProjectDragStart : undefined}
        onDragEnd={canDragProject ? handleProjectDragEnd : undefined}
      >
        <AppTooltip content={group.project?.path ?? projectTitle} side="top">
          <button
            type="button"
            className="sidebar-project-toggle"
            aria-expanded={expanded}
            aria-controls={groupDomId}
            onClick={() => onToggleProject(group.projectId, expanded)}
            disabled={Boolean(filter)}
          >
            <Chevron aria-hidden="true" />
            {isActiveProject ? null : <FolderOpen aria-hidden="true" />}
            <span className="truncate">
              {isActiveProject ? t('sidebar.recentSessions') : projectTitle}
            </span>
            {group.sessionCount > 0 ? (
              <span className="sidebar-project-count">
                {numberFormat.format(group.sessionCount)}
              </span>
            ) : null}
          </button>
        </AppTooltip>
        {canCreate && !isActiveProject ? (
          <AppTooltip content={t('sidebar.newProjectSession', { title: projectTitle })} side="top">
            <Button
              size="icon-sm"
              variant="ghost"
              className="sidebar-project-new"
              aria-label={t('sidebar.newProjectSession', { title: projectTitle })}
              onClick={() => (onNewProject ? onNewProject(group.projectId) : onNew())}
            >
              <Plus aria-hidden="true" />
            </Button>
          </AppTooltip>
        ) : null}
      </div>
      <SidebarSessionGroupBody
        groupId={group.projectId}
        groupDomId={groupDomId}
        title={projectTitle}
        expanded={expanded}
        flat={isActiveProject}
        dateSort={dateSort}
        visibleNodes={visibleNodes}
        visibleRootIds={visibleRootIds}
        hiddenCount={hiddenCount}
        canCollapse={canCollapse}
        overflowSelectedId={overflowSelectedId}
        selectedPath={selectedPath}
        pinnedIds={pinnedIds}
        manualSet={manualSet}
        hasManualOrder={sessionSort === 'manual' && Boolean(manualOrder?.length)}
        showRelativeTime={showRelativeTime}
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
        beforeList={beforeList}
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
    </m.section>
  );
});
