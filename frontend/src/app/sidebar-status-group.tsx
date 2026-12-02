/**
 * @file 记忆化渲染侧栏按任务处理状态分组的会话区块。
 * @implementation 复用 SidebarSessionGroupBody 按待审批、执行中、排队中、正在停止、执行异常、已中断、已完成、空闲与已归档分组展示，支持双行项目副标题与渐进折叠。
 * @updated 2026-12-02T06:12:00-06:00
 */
import { memo, useMemo } from 'react';
import type { Transition } from 'motion/react';
import * as m from 'motion/react-m';
import {
  Activity,
  AlertCircle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  MessageSquare,
  OctagonX,
  PauseCircle,
  ShieldAlert,
  StopCircle,
} from 'lucide-react';
import type { Run, RunStatus, Session } from '@shared/types';
import { useUiTranslation } from '@/i18n';
import {
  sliceVisibleSessionNodes,
  sortSessionNodes,
  type DropPosition,
  type SidebarSessionSort,
} from '@/features/sidebar/sidebar-preferences';
import type { SessionStatusBucket, StatusSessionGroup } from './session-tree';
import { SidebarSessionGroupBody } from './sidebar-session-group-body';
import type { SessionAction } from './sidebar-session-menu';
import type { ActiveSessionDrag, SessionProjectSubtitle } from './sidebar-session-row';

const STATUS_ICONS: Record<SessionStatusBucket, typeof Activity> = {
  awaiting_permission: ShieldAlert,
  running: Activity,
  queued: Clock,
  stopping: OctagonX,
  failed: AlertCircle,
  interrupted: PauseCircle,
  stopped: StopCircle,
  completed: CheckCircle2,
  idle: MessageSquare,
  archived: Archive,
};

const GROUP_LAYOUT_TRANSITION: Transition = {
  layout: { type: 'spring', stiffness: 460, damping: 38, mass: 0.8 },
};

export function statusGroupId(statusKey: SessionStatusBucket): string {
  return `status:${statusKey}`;
}

export interface SidebarStatusGroupProps {
  readonly group: StatusSessionGroup;
  readonly selected: string | undefined;
  readonly filter: string;
  readonly treeId: string;
  readonly visibleLimit: number;
  readonly showAllSessions: boolean;
  readonly sessionSort: SidebarSessionSort;
  readonly autoPinActive: boolean;
  readonly showRelativeTime: boolean;
  readonly pinnedIds: ReadonlySet<string>;
  readonly resolveProjectSubtitle?: (session: Session) => SessionProjectSubtitle | undefined;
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

export const SidebarStatusGroup = memo(function SidebarStatusGroup({
  group,
  selected,
  filter,
  treeId,
  visibleLimit,
  showAllSessions,
  sessionSort,
  autoPinActive,
  showRelativeTime,
  pinnedIds,
  resolveProjectSubtitle,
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
}: SidebarStatusGroupProps) {
  const { t, locale } = useUiTranslation('navigation');
  const groupId = statusGroupId(group.statusKey);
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
  const title =
    group.statusKey === 'archived'
      ? t('session.archived')
      : (runStatus[group.statusKey] ?? t('status.idle'));
  const groupDomId = `${treeId}-status-${group.statusKey}`;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const StatusIcon = STATUS_ICONS[group.statusKey];

  return (
    <m.section
      layout="position"
      transition={GROUP_LAYOUT_TRANSITION}
      className="sidebar-project"
      data-status-group={group.statusKey}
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
          onClick={() => onToggleGroup(groupId, expanded)}
          disabled={Boolean(filter)}
        >
          <Chevron aria-hidden="true" />
          <StatusIcon className="sidebar-status-icon" aria-hidden="true" />
          <span className="truncate">{title}</span>
          <span className="sidebar-project-count">{numberFormat.format(group.sessionCount)}</span>
        </button>
      </div>
      <SidebarSessionGroupBody
        groupId={groupId}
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
    </m.section>
  );
});
