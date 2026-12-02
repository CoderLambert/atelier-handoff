/**
 * @file 记忆化渲染侧栏顶部的独立置顶会话模块（为空时自动隐藏）。
 * @implementation 复用 SidebarSessionGroupBody 支持置顶会话拖拽重排、上下移动、取消置顶及项目副标题显示，与下方分组列表视觉轻分层。
 * @updated 2026-12-02T06:12:00-06:00
 */
import { memo, useMemo } from 'react';
import type { Transition } from 'motion/react';
import * as m from 'motion/react-m';
import { ChevronDown, ChevronRight, Pin } from 'lucide-react';
import type { Run, RunStatus, Session } from '@shared/types';
import { useUiTranslation } from '@/i18n';
import type { DropPosition } from '@/features/sidebar/sidebar-preferences';
import { findSessionPath, type SessionNode } from './session-tree';
import { SidebarSessionGroupBody } from './sidebar-session-group-body';
import type { SessionAction } from './sidebar-session-menu';
import type { ActiveSessionDrag, SessionProjectSubtitle } from './sidebar-session-row';

export const pinnedGroupId = 'pinned';
const PINNED_TRANSITION: Transition = {
  layout: { type: 'spring', stiffness: 460, damping: 38, mass: 0.8 },
  opacity: { duration: 0.16 },
  y: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
};

export interface SidebarPinnedGroupProps {
  readonly nodes: readonly SessionNode[];
  readonly selected: string | undefined;
  readonly filter: string;
  readonly treeId: string;
  readonly showRelativeTime: boolean;
  readonly resolveProjectSubtitle?: (session: Session) => SessionProjectSubtitle | undefined;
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
  readonly onSessionDragStart: (drag: ActiveSessionDrag) => void;
  readonly onDragEndAll: () => void;
  readonly onReorderPinned: (
    visiblePinnedIds: readonly string[],
    draggedId: string,
    targetId: string,
    position: DropPosition,
  ) => void;
  readonly onUnpinSession: (sessionId: string) => void;
  readonly onMovePinned: (
    visiblePinnedIds: readonly string[],
    sessionId: string,
    direction: 'up' | 'down',
  ) => void;
}

export const SidebarPinnedGroup = memo(function SidebarPinnedGroup({
  nodes,
  selected,
  filter,
  treeId,
  showRelativeTime,
  resolveProjectSubtitle,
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
  onSessionDragStart,
  onDragEndAll,
  onReorderPinned,
  onUnpinSession,
  onMovePinned,
}: SidebarPinnedGroupProps) {
  const { t } = useUiTranslation('navigation');
  const visibleRootIds = useMemo(() => nodes.map((node) => node.session.id), [nodes]);
  const pinnedSet = useMemo(() => new Set(visibleRootIds), [visibleRootIds]);
  const selectedPath = useMemo(() => findSessionPath([...nodes], selected), [nodes, selected]);

  if (!nodes.length) return null;

  const revealSelected = selectedPath.length > 0 && closedSelection !== selected;
  const expanded = Boolean(filter) || revealSelected || !hasClosedEntry;
  const title = t('sidebar.pinnedSection');
  const groupDomId = `${treeId}-pinned`;
  const Chevron = expanded ? ChevronDown : ChevronRight;

  return (
    <m.section
      layout="position"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={PINNED_TRANSITION}
      className="sidebar-project sidebar-pinned-section"
      data-pinned-group="true"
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
          onClick={() => onToggleGroup(pinnedGroupId, expanded)}
          disabled={Boolean(filter)}
        >
          <Chevron aria-hidden="true" />
          <Pin className="sidebar-pinned-icon" aria-hidden="true" />
          <span className="truncate">{title}</span>
          <span className="sidebar-project-count">{numberFormat.format(nodes.length)}</span>
        </button>
      </div>
      <SidebarSessionGroupBody
        groupId={pinnedGroupId}
        groupDomId={groupDomId}
        title={title}
        expanded={expanded}
        flat
        showPinBadge={false}
        visibleNodes={nodes}
        visibleRootIds={visibleRootIds}
        hiddenCount={0}
        canCollapse={false}
        selectedPath={selectedPath}
        pinnedIds={pinnedSet}
        manualSet={pinnedSet}
        hasManualOrder={false}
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
        onToggleListExpanded={() => undefined}
        onSessionDragStart={onSessionDragStart}
        onDragEndAll={onDragEndAll}
        onReorderSession={(_groupId, rootIds, draggedId, targetId, position) =>
          onReorderPinned(rootIds, draggedId, targetId, position)
        }
        onPinSession={() => undefined}
        onUnpinSession={(_groupId, sessionId) => onUnpinSession(sessionId)}
        onMoveSession={(_groupId, rootIds, sessionId, direction) =>
          onMovePinned(rootIds, sessionId, direction)
        }
        onResetGroupOrder={() => undefined}
      />
    </m.section>
  );
});
