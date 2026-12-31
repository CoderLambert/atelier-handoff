/**
 * @file 复用置顶区、项目分组、状态分组、平铺列表与独立会话分组的公共会话列表体。
 * @implementation 统一处理渐进折叠、agy 风格轻量「查看全部 (N)」展开条、相对时间与项目副标题透传及无障碍重排接线。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { Fragment, memo, useMemo, type ReactNode } from 'react';
import { LayoutGroup } from 'motion/react';
import { RotateCcw } from 'lucide-react';
import type { Run, RunStatus, Session } from '@shared/types';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import type { DropPosition } from '@features/sidebar';
import type { SessionNode } from '../session/tree';
import type { SessionAction } from './session-menu';
import {
  SidebarSessionRow,
  type ActiveSessionDrag,
  type SessionProjectSubtitle,
} from './session-row';
import { AppTooltip } from '@components/ui/tooltip';
import { sidebarDateHeadings } from './session-buckets';

export const SidebarSessionGroupBody = memo(function SidebarSessionGroupBody({
  groupId,
  groupDomId,
  title,
  expanded,
  flat = false,
  dateSort,
  showPinBadge = true,
  pinnedIds,
  visibleNodes,
  visibleRootIds,
  hiddenCount,
  canCollapse,
  overflowSelectedId,
  selectedPath,
  manualSet,
  hasManualOrder,
  showRelativeTime = true,
  resolveProjectSubtitle,
  activeSessionDrag,
  dragClearSeq,
  selected,
  filter,
  treeId,
  numberFormat,
  bySession,
  unseenOutcomes,
  closedBranches,
  runStatus,
  menuBoundary,
  now,
  beforeList,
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
}: {
  groupId: string;
  groupDomId: string;
  title: string;
  expanded: boolean;
  flat?: boolean;
  dateSort?: 'created' | 'updated';
  showPinBadge?: boolean;
  pinnedIds?: ReadonlySet<string>;
  visibleNodes: readonly SessionNode[];
  visibleRootIds: readonly string[];
  hiddenCount: number;
  canCollapse: boolean;
  overflowSelectedId?: string;
  selectedPath: readonly string[];
  manualSet: ReadonlySet<string>;
  hasManualOrder: boolean;
  showRelativeTime?: boolean;
  resolveProjectSubtitle?: (session: Session) => SessionProjectSubtitle | undefined;
  activeSessionDrag: ActiveSessionDrag | null;
  dragClearSeq: number;
  selected: string | undefined;
  filter: string;
  treeId: string;
  numberFormat: Intl.NumberFormat;
  bySession: ReadonlyMap<string, Run>;
  unseenOutcomes: Readonly<Record<string, RunStatus | undefined>>;
  closedBranches: ReadonlyMap<string, string | undefined>;
  runStatus: Readonly<Partial<Record<RunStatus | 'idle', string>>>;
  menuBoundary: HTMLElement | null;
  now: Date;
  beforeList?: ReactNode;
  onSession: (id: string) => void;
  onSessionAction?: (type: SessionAction, session: Session) => void;
  onToggleBranch: (sessionId: string, expanded: boolean) => void;
  onToggleListExpanded: (groupId: string) => void;
  onSessionDragStart: (drag: ActiveSessionDrag) => void;
  onDragEndAll: () => void;
  onReorderSession: (
    groupId: string,
    visibleRootIds: readonly string[],
    draggedId: string,
    targetId: string,
    position: DropPosition,
  ) => void;
  onPinSession: (groupId: string, sessionId: string) => void;
  onUnpinSession: (groupId: string, sessionId: string) => void;
  onMoveSession: (
    groupId: string,
    visibleRootIds: readonly string[],
    sessionId: string,
    direction: 'up' | 'down',
  ) => void;
  onResetGroupOrder: (groupId: string) => void;
}) {
  const { t } = useUiTranslation('navigation');
  const orderKey = useMemo(() => visibleNodes.map((n) => n.session.id).join('|'), [visibleNodes]);
  const dates = useMemo(
    () => (dateSort ? sidebarDateHeadings(visibleNodes, now, dateSort) : undefined),
    [dateSort, now, visibleNodes],
  );
  return (
    <div
      id={groupDomId}
      className={cn('sidebar-group-body', flat && 'sidebar-group-body-flat')}
      hidden={!expanded}
    >
      {beforeList}
      {visibleNodes.length > 0 ? (
        <LayoutGroup id={groupDomId}>
          <ul className="history-tree" aria-label={t('sidebar.sessionTree', { title })}>
            {visibleNodes.map((node, index) => {
              const heading = dates?.get(node.session.id);
              return (
                <Fragment key={node.session.id}>
                  {heading ? (
                    <li className="sidebar-date-heading">
                      <span>{t(heading.key)}</span>
                      <span>{numberFormat.format(heading.count)}</span>
                    </li>
                  ) : null}
                  <SidebarSessionRow
                    node={node}
                    groupId={groupId}
                    pinned={
                      pinnedIds ? pinnedIds.has(node.session.id) : manualSet.has(node.session.id)
                    }
                    showPinBadge={showPinBadge}
                    overflowSelected={overflowSelectedId === node.session.id}
                    showRelativeTime={showRelativeTime}
                    resolveProjectSubtitle={resolveProjectSubtitle}
                    canMoveUp={index > 0}
                    canMoveDown={index < visibleNodes.length - 1}
                    activeSessionDrag={activeSessionDrag}
                    dragClearSeq={dragClearSeq}
                    layoutDependency={orderKey}
                    depth={0}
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
                    onSessionDragStart={onSessionDragStart}
                    onDragEndAll={onDragEndAll}
                    onReorderSession={(draggedId, targetId, position) =>
                      onReorderSession(groupId, visibleRootIds, draggedId, targetId, position)
                    }
                    onPinSession={(sessionId) => onPinSession(groupId, sessionId)}
                    onUnpinSession={(sessionId) => onUnpinSession(groupId, sessionId)}
                    onMoveSession={(sessionId, direction) =>
                      onMoveSession(groupId, visibleRootIds, sessionId, direction)
                    }
                  />
                </Fragment>
              );
            })}
          </ul>
        </LayoutGroup>
      ) : null}
      {hiddenCount > 0 || canCollapse || hasManualOrder ? (
        <div className="sidebar-group-footer">
          {hiddenCount > 0 ? (
            <button
              type="button"
              className="sidebar-see-all"
              onClick={() => onToggleListExpanded(groupId)}
            >
              {t('sidebar.showMoreSessions', {
                countText: numberFormat.format(visibleRootIds.length),
              })}
            </button>
          ) : canCollapse ? (
            <button
              type="button"
              className="sidebar-see-all"
              onClick={() => onToggleListExpanded(groupId)}
            >
              {t('sidebar.collapseSessions')}
            </button>
          ) : null}
          {hasManualOrder ? (
            <AppTooltip content={t('sidebar.resetGroupOrder')} side="top">
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="sidebar-reset-order"
                aria-label={t('sidebar.resetGroupOrder')}
                onClick={() => onResetGroupOrder(groupId)}
              >
                <RotateCcw aria-hidden="true" />
              </Button>
            </AppTooltip>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});
