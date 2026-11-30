/**
 * @file 记忆化渲染侧栏无项目独立会话分组及新建入口。
 * @implementation 复用项目分组的视觉层级与行项组件，仅展示 projectId 为 null 的独立会话并提供草稿先行的新建按钮。
 * @updated 2026-11-30T15:20:00+08:00
 */
import { memo } from 'react';
import { ChevronDown, ChevronRight, MessageSquare, Plus } from 'lucide-react';
import type { Run, RunStatus, Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';
import { paginateSessionTree, type SessionNode, type SessionTreePagination } from './session-tree';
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
  readonly pagination: SessionTreePagination | undefined;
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
  readonly onPageChange: (groupId: string, page: number) => void;
}

export const SidebarStandaloneGroup = memo(function SidebarStandaloneGroup({
  nodes,
  sessionCount,
  archivedCount,
  selected,
  filter,
  treeId,
  sessionsLoaded,
  pagination,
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
  onPageChange,
}: SidebarStandaloneGroupProps) {
  const { t } = useUiTranslation('navigation');
  const page = paginateSessionTree(nodes, selected, filter, pagination);
  const revealSelected = page.selectedPath.length > 0 && closedSelection !== selected;
  const expanded = Boolean(filter) || revealSelected || !hasClosedEntry;
  const title = t('sidebar.standaloneSessions');
  const groupDomId = `${treeId}-standalone`;
  const Chevron = expanded ? ChevronDown : ChevronRight;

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
      <div id={groupDomId} hidden={!expanded}>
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
        {nodes.length > 0 ? (
          <ul className="history-tree" aria-label={t('sidebar.sessionTree', { title })}>
            {page.nodes.map((node) => (
              <SidebarSessionRow
                key={node.session.id}
                node={node}
                depth={0}
                selected={selected}
                selectedPath={page.selectedPath}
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
              />
            ))}
          </ul>
        ) : null}
        {page.lastPage > 0 ? (
          <div className="sidebar-pagination">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={page.page <= 0}
              onClick={() => onPageChange(standaloneGroupId, page.page - 1)}
            >
              {t('sidebar.previousPage')}
            </Button>
            <span>
              {t('sidebar.page', {
                page: numberFormat.format(page.page + 1),
                total: numberFormat.format(page.lastPage + 1),
              })}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={page.page >= page.lastPage}
              onClick={() => onPageChange(standaloneGroupId, page.page + 1)}
            >
              {t('sidebar.nextPage')}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
});
