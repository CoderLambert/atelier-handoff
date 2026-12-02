/**
 * @file 复用项目分组与独立会话分组的公共会话列表体（排序、渐进折叠、树渲染与底部展开/重置）。
 * @implementation 消除 sidebar-project-group 与 sidebar-standalone-group 的重复列表逻辑，统一维护排序、折叠与无障碍重排接线。
 * @updated 2026-12-02T03:45:00-06:00
 */
import { memo, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import type { Run, RunStatus, Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { DropPosition } from '@/features/sidebar/sidebar-preferences';
import type { SessionNode } from './session-tree';
import type { SessionAction } from './sidebar-session-menu';
import { SidebarSessionRow, type ActiveSessionDrag } from './sidebar-session-row';

export const SidebarSessionGroupBody = memo(function SidebarSessionGroupBody({
  groupId,
  groupDomId,
  title,
  expanded,
  visibleNodes,
  visibleRootIds,
  hiddenCount,
  canCollapse,
  overflowSelectedId,
  selectedPath,
  manualSet,
  hasManualOrder,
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
  visibleNodes: readonly SessionNode[];
  visibleRootIds: readonly string[];
  hiddenCount: number;
  canCollapse: boolean;
  overflowSelectedId?: string;
  selectedPath: readonly string[];
  manualSet: ReadonlySet<string>;
  hasManualOrder: boolean;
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
  return (
    <div id={groupDomId} className="sidebar-group-body" hidden={!expanded}>
      {beforeList}
      {visibleNodes.length > 0 ? (
        <ul className="history-tree" aria-label={t('sidebar.sessionTree', { title })}>
          {visibleNodes.map((node, index) => (
            <SidebarSessionRow
              key={node.session.id}
              node={node}
              groupId={groupId}
              pinned={manualSet.has(node.session.id)}
              overflowSelected={overflowSelectedId === node.session.id}
              canMoveUp={index > 0}
              canMoveDown={index < visibleNodes.length - 1}
              activeSessionDrag={activeSessionDrag}
              dragClearSeq={dragClearSeq}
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
              onClick={() => onToggleListExpanded(groupId)}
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
              onClick={() => onToggleListExpanded(groupId)}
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
              onClick={() => onResetGroupOrder(groupId)}
            >
              <RotateCcw aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});
