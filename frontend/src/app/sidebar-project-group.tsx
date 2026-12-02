/**
 * @file 记忆化渲染侧栏单个项目分组及其会话树、渐进折叠与拖放重排控件。
 * @implementation 支持项目分组拖动排序、同组根会话手动排序、默认展示最近 N 条与一键展开/收起。
 * @updated 2026-12-02T02:56:00-06:00
 */
import { memo, useMemo, useState, type DragEvent } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, FolderOpen, Plus, RotateCcw } from 'lucide-react';
import type { Run, RunStatus, Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { ProjectSessionGroup } from './session-tree';
import {
  applySessionOrder,
  sliceVisibleSessionNodes,
  type DropPosition,
} from './sidebar-preferences';
import type { SessionAction } from './sidebar-session-menu';
import { SidebarSessionRow } from './sidebar-session-row';

const PROJECT_DRAG_MIME = 'application/x-atelier-project';
let activeProjectDragId: string | null = null;

export interface SidebarProjectGroupProps {
  readonly group: ProjectSessionGroup;
  readonly selected: string | undefined;
  readonly filter: string;
  readonly treeId: string;
  readonly activeProjectId: string | undefined;
  readonly sessionsLoaded: boolean;
  readonly visibleLimit: number;
  readonly listExpanded: boolean;
  readonly manualOrder: readonly string[] | undefined;
  readonly activeSessionIds: ReadonlySet<string>;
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
  readonly onReorderProject: (draggedId: string, targetId: string, position: DropPosition) => void;
  readonly onReorderSession: (
    groupId: string,
    visibleRootIds: readonly string[],
    draggedId: string,
    targetId: string,
    position: DropPosition,
  ) => void;
  readonly onUnpinSession: (groupId: string, sessionId: string) => void;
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
  listExpanded,
  manualOrder,
  activeSessionIds,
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
  onReorderProject,
  onReorderSession,
  onUnpinSession,
  onResetGroupOrder,
}: SidebarProjectGroupProps) {
  const { t } = useUiTranslation('navigation');
  const [dragging, setDragging] = useState(false);
  const [dropPosition, setDropPosition] = useState<DropPosition | null>(null);

  const orderedNodes = useMemo(
    () => applySessionOrder(group.nodes, manualOrder),
    [group.nodes, manualOrder],
  );
  const manualSet = useMemo(() => new Set(manualOrder ?? []), [manualOrder]);
  const { visibleNodes, hiddenCount, selectedPath, canCollapse, overflowSelectedId } = useMemo(
    () =>
      sliceVisibleSessionNodes(orderedNodes, {
        limit: visibleLimit,
        expanded: listExpanded,
        filter,
        selected,
        activeSessionIds,
        manualOrder,
      }),
    [orderedNodes, visibleLimit, listExpanded, filter, selected, activeSessionIds, manualOrder],
  );

  const revealSelected = selectedPath.length > 0 && closedSelection !== selected;
  const expanded = Boolean(filter) || revealSelected || !hasClosedEntry;
  const projectTitle =
    group.project?.name ?? t('sidebar.unavailableProject', { id: group.projectId });
  const groupDomId = `${treeId}-project-${group.projectId}`;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const canCreate =
    group.project?.available && (onNewProject || activeProjectId === group.projectId);
  const canDragProject = !filter;
  const visibleRootIds = useMemo(() => orderedNodes.map((node) => node.session.id), [orderedNodes]);
  const hasManualOrder = Boolean(manualOrder?.length);

  const handleProjectDragStart = (event: DragEvent<HTMLDivElement>) => {
    if (!canDragProject) return;
    activeProjectDragId = group.projectId;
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
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDropPosition(null);
    }
  };

  const handleProjectDrop = (event: DragEvent<HTMLElement>) => {
    const draggedId = activeProjectDragId;
    setDropPosition(null);
    if (!canDragProject || !draggedId || draggedId === group.projectId) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const pos: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    activeProjectDragId = null;
    onReorderProject(draggedId, group.projectId, pos);
  };

  const handleProjectDragEnd = () => {
    activeProjectDragId = null;
    setDragging(false);
    setDropPosition(null);
  };

  return (
    <section
      className="sidebar-project"
      data-project-id={group.projectId}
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
        <button
          type="button"
          className="sidebar-project-toggle"
          aria-expanded={expanded}
          aria-controls={groupDomId}
          title={group.project?.path ?? projectTitle}
          onClick={() => onToggleProject(group.projectId, expanded)}
          disabled={Boolean(filter)}
        >
          <Chevron aria-hidden="true" />
          <FolderOpen aria-hidden="true" />
          <span className="truncate">{projectTitle}</span>
          <span className="sidebar-project-count">{numberFormat.format(group.sessionCount)}</span>
        </button>
        {canCreate ? (
          <Button
            size="icon-sm"
            variant="ghost"
            className="sidebar-project-new"
            aria-label={t('sidebar.newProjectSession', { title: projectTitle })}
            title={t('sidebar.newProjectSession', { title: projectTitle })}
            onClick={() => (onNewProject ? onNewProject(group.projectId) : onNew())}
          >
            <Plus aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <div id={groupDomId} className="sidebar-group-body" hidden={!expanded}>
        {group.archivedCount > 0 ? (
          <p className="sidebar-archive-summary">
            {t('sidebar.archivedSessions', {
              count: group.archivedCount,
              countText: numberFormat.format(group.archivedCount),
            })}
          </p>
        ) : null}
        {group.project && !group.project.available ? (
          <p className="sidebar-project-empty">{t('sidebar.projectUnavailable')}</p>
        ) : null}
        {!group.nodes.length && sessionsLoaded ? (
          <p className="sidebar-project-empty">{t('sidebar.noSessions')}</p>
        ) : null}
        {visibleNodes.length > 0 ? (
          <ul
            className="history-tree"
            aria-label={t('sidebar.sessionTree', { title: projectTitle })}
          >
            {visibleNodes.map((node) => (
              <SidebarSessionRow
                key={node.session.id}
                node={node}
                groupId={group.projectId}
                pinned={manualSet.has(node.session.id)}
                overflowSelected={overflowSelectedId === node.session.id}
                selected={selected}
                selectedPath={selectedPath}
                filter={filter}
                treeId={treeId}
                bySession={bySession}
                unseenOutcomes={unseenOutcomes}
                closedBranches={closedBranches}
                runStatus={runStatus}
                menuBoundary={menuBoundary}
                now={now}
                onSession={onSession}
                onSessionAction={onSessionAction}
                onToggleBranch={onToggleBranch}
                onReorderSession={(draggedId, targetId, position) =>
                  onReorderSession(group.projectId, visibleRootIds, draggedId, targetId, position)
                }
                onUnpinSession={(sessionId) => onUnpinSession(group.projectId, sessionId)}
              />
            ))}
          </ul>
        ) : null}
        {hiddenCount > 0 || canCollapse || hasManualOrder ? (
          <div className="sidebar-group-footer">
            {hiddenCount > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="sidebar-expand-more"
                onClick={() => onToggleListExpanded(group.projectId)}
              >
                <ChevronDown aria-hidden="true" />
                <span>
                  {t('sidebar.showMoreSessions', { countText: numberFormat.format(hiddenCount) })}
                </span>
              </Button>
            ) : canCollapse ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="sidebar-expand-more"
                onClick={() => onToggleListExpanded(group.projectId)}
              >
                <ChevronUp aria-hidden="true" />
                <span>{t('sidebar.collapseSessions')}</span>
              </Button>
            ) : null}
            {hasManualOrder ? (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="sidebar-reset-order"
                aria-label={t('sidebar.resetGroupOrder')}
                title={t('sidebar.resetGroupOrder')}
                onClick={() => onResetGroupOrder(group.projectId)}
              >
                <RotateCcw aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
});
