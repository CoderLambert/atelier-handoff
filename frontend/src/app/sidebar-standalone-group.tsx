/**
 * @file 记忆化渲染侧栏无项目独立会话分组及新建入口。
 * @implementation 复用项目分组的渐进折叠与同组根会话拖动排序体验，仅展示 projectId 为 null 的独立会话。
 * @updated 2026-12-02T02:56:00-06:00
 */
import { memo, useMemo } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, MessageSquare, Plus, RotateCcw } from 'lucide-react';
import type { Run, RunStatus, Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { SessionNode } from './session-tree';
import {
  applySessionOrder,
  sliceVisibleSessionNodes,
  type DropPosition,
} from './sidebar-preferences';
import type { SessionAction } from './sidebar-session-menu';
import { SidebarSessionRow } from './sidebar-session-row';

export const standaloneGroupId = 'standalone';

export interface SidebarStandaloneGroupProps {
  readonly nodes: SessionNode[];
  readonly sessionCount: number;
  readonly archivedCount: number;
  readonly selected: string | undefined;
  readonly filter: string;
  readonly treeId: string;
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
  readonly onNewStandalone: () => void;
  readonly onToggleGroup: (groupId: string, expanded: boolean) => void;
  readonly onToggleBranch: (sessionId: string, expanded: boolean) => void;
  readonly onToggleListExpanded: (groupId: string) => void;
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

export const SidebarStandaloneGroup = memo(function SidebarStandaloneGroup({
  nodes,
  sessionCount,
  archivedCount,
  selected,
  filter,
  treeId,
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
  onNewStandalone,
  onToggleGroup,
  onToggleBranch,
  onToggleListExpanded,
  onReorderSession,
  onUnpinSession,
  onResetGroupOrder,
}: SidebarStandaloneGroupProps) {
  const { t } = useUiTranslation('navigation');
  const orderedNodes = useMemo(() => applySessionOrder(nodes, manualOrder), [nodes, manualOrder]);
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
  const title = t('sidebar.standaloneSessions');
  const groupDomId = `${treeId}-standalone`;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const visibleRootIds = useMemo(() => orderedNodes.map((node) => node.session.id), [orderedNodes]);
  const hasManualOrder = Boolean(manualOrder?.length);

  if (filter && !nodes.length) return null;

  return (
    <section className="sidebar-project" data-standalone-group="true" aria-label={title}>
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
          <span className="sidebar-project-count">{numberFormat.format(sessionCount)}</span>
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
      <div id={groupDomId} className="sidebar-group-body" hidden={!expanded}>
        {archivedCount > 0 ? (
          <p className="sidebar-archive-summary">
            {t('sidebar.archivedSessions', {
              count: archivedCount,
              countText: numberFormat.format(archivedCount),
            })}
          </p>
        ) : null}
        {!nodes.length && sessionsLoaded ? (
          <p className="sidebar-project-empty">{t('sidebar.noStandaloneSessions')}</p>
        ) : null}
        {visibleNodes.length > 0 ? (
          <ul className="history-tree" aria-label={t('sidebar.sessionTree', { title })}>
            {visibleNodes.map((node) => (
              <SidebarSessionRow
                key={node.session.id}
                node={node}
                groupId={standaloneGroupId}
                pinned={manualSet.has(node.session.id)}
                overflowSelected={overflowSelectedId === node.session.id}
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
                onReorderSession={(draggedId, targetId, position) =>
                  onReorderSession(standaloneGroupId, visibleRootIds, draggedId, targetId, position)
                }
                onUnpinSession={(sessionId) => onUnpinSession(standaloneGroupId, sessionId)}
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
                onClick={() => onToggleListExpanded(standaloneGroupId)}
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
                onClick={() => onToggleListExpanded(standaloneGroupId)}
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
                onClick={() => onResetGroupOrder(standaloneGroupId)}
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
