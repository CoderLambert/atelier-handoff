/**
 * @file 记忆化渲染侧栏无项目独立会话分组及新建入口。
 * @implementation 复用 SidebarSessionGroupBody 处理排序、渐进折叠与相对时间透传，仅展示 projectId 为 null 的独立会话。
 * @updated 2026-12-02T06:12:00-06:00
 */
import { memo, useMemo } from 'react';
import type { Transition } from 'motion/react';
import * as m from 'motion/react-m';
import { ChevronDown, ChevronRight, MessageSquare, Plus } from 'lucide-react';
import type { Run, RunStatus, Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';
import {
  sliceVisibleSessionNodes,
  sortSessionNodes,
  type DropPosition,
  type SidebarSessionSort,
} from '@/features/sidebar/sidebar-preferences';
import type { SessionNode } from './session-tree';
import { SidebarSessionGroupBody } from './sidebar-session-group-body';
import type { SessionAction } from './sidebar-session-menu';
import type { ActiveSessionDrag } from './sidebar-session-row';

export const standaloneGroupId = 'standalone';
const GROUP_LAYOUT_TRANSITION: Transition = {
  layout: { type: 'spring', stiffness: 460, damping: 38, mass: 0.8 },
};

export interface SidebarStandaloneGroupProps {
  readonly nodes: SessionNode[];
  readonly sessionCount: number;
  readonly archivedCount: number;
  readonly selected: string | undefined;
  readonly filter: string;
  readonly hasActiveFilters: boolean;
  readonly treeId: string;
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
  readonly activeSessionDrag: ActiveSessionDrag | null;
  readonly dragClearSeq: number;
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
  readonly onNewStandalone: () => void;
  readonly onToggleGroup: (groupId: string, expanded: boolean) => void;
  readonly onToggleBranch: (sessionId: string, expanded: boolean) => void;
  readonly onToggleListExpanded: (groupId: string) => void;
  readonly onSessionDragStart: (drag: ActiveSessionDrag) => void;
  readonly onDragEndAll: () => void;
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

export const SidebarStandaloneGroup = memo(function SidebarStandaloneGroup({
  nodes,
  sessionCount,
  selected,
  filter,
  hasActiveFilters,
  treeId,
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
  activeSessionDrag,
  dragClearSeq,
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
  onNewStandalone,
  onToggleGroup,
  onToggleBranch,
  onToggleListExpanded,
  onSessionDragStart,
  onDragEndAll,
  onReorderSession,
  onPinSession,
  onUnpinSession,
  onMoveSession,
  onResetGroupOrder,
}: SidebarStandaloneGroupProps) {
  const { t, locale } = useUiTranslation('navigation');
  const orderedNodes = useMemo(
    () =>
      sortSessionNodes(nodes, {
        sortBy: sessionSort,
        manualOrder,
        autoPinActive,
        activeSessionIds,
        selected,
        locale,
      }),
    [nodes, sessionSort, manualOrder, autoPinActive, activeSessionIds, selected, locale],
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
  const title = t('sidebar.standaloneSessions');
  const groupDomId = `${treeId}-standalone`;
  const Chevron = expanded ? ChevronDown : ChevronRight;

  if ((filter || hasActiveFilters) && !nodes.length) return null;

  const beforeList =
    !nodes.length && sessionsLoaded ? (
      <p className="sidebar-project-empty">{t('sidebar.noStandaloneSessions')}</p>
    ) : null;

  return (
    <m.section
      layout="position"
      transition={GROUP_LAYOUT_TRANSITION}
      className="sidebar-project"
      data-standalone-group="true"
      data-active-project={selectedPath.length > 0 || undefined}
      aria-label={title}
    >
      <div className="sidebar-project-heading">
        <button
          type="button"
          className="sidebar-project-toggle"
          aria-expanded={expanded}
          aria-controls={groupDomId}
          title={title}
          onClick={() => onToggleGroup(standaloneGroupId, expanded)}
          disabled={Boolean(filter)}
        >
          <Chevron aria-hidden="true" />
          <MessageSquare aria-hidden="true" />
          <span className="truncate">{title}</span>
          {sessionCount > 0 ? (
            <span className="sidebar-project-count">{numberFormat.format(sessionCount)}</span>
          ) : null}
        </button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="sidebar-project-new"
          aria-label={t('sidebar.newStandaloneSession')}
          title={t('sidebar.newStandaloneSession')}
          onClick={onNewStandalone}
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>
      <SidebarSessionGroupBody
        groupId={standaloneGroupId}
        groupDomId={groupDomId}
        title={title}
        expanded={expanded}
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
