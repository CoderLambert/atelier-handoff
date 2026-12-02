/**
 * @file 记忆化渲染侧栏单条会话及分支树节点。
 * @implementation 按需递归渲染展开的子分支行，为同分组根会话提供轻量原生拖放重排与手动置顶标识。
 * @updated 2026-12-02T02:56:00-06:00
 */
import { memo, useState, type DragEvent } from 'react';
import { Archive, ChevronDown, ChevronRight, GitBranch, History, Pin } from 'lucide-react';
import type { Run, RunStatus, Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { formatSessionTime } from '@/utils/format';
import type { SessionNode } from './session-tree';
import type { DropPosition } from './sidebar-preferences';
import { SidebarSessionMenu, type SessionAction } from './sidebar-session-menu';

const SESSION_DRAG_MIME = 'application/x-atelier-session';

interface DraggedSessionPayload {
  groupId: string;
  sessionId: string;
}

let activeSessionDrag: DraggedSessionPayload | null = null;

export interface SidebarSessionRowProps {
  readonly node: SessionNode;
  readonly groupId?: string;
  readonly pinned?: boolean;
  readonly overflowSelected?: boolean;
  readonly selected: string | undefined;
  readonly selectedPath: readonly string[];
  readonly filter: string;
  readonly treeId: string;
  readonly depth?: number;
  readonly bySession: ReadonlyMap<string, Run>;
  readonly unseenOutcomes: Readonly<Record<string, RunStatus | undefined>>;
  readonly closedBranches: ReadonlyMap<string, string | undefined>;
  readonly runStatus: Readonly<Partial<Record<RunStatus | 'idle', string>>>;
  readonly menuBoundary: HTMLElement | null;
  readonly now: Date;
  readonly onSession: (id: string) => void;
  readonly onSessionAction?: (type: SessionAction, session: Session) => void;
  readonly onToggleBranch: (sessionId: string, expanded: boolean) => void;
  readonly onReorderSession?: (draggedId: string, targetId: string, position: DropPosition) => void;
  readonly onUnpinSession?: (sessionId: string) => void;
}

export const SidebarSessionRow = memo(function SidebarSessionRow({
  node: { session, children, priorVersion },
  groupId,
  pinned = false,
  overflowSelected = false,
  selected,
  selectedPath,
  filter,
  treeId,
  depth = 0,
  bySession,
  unseenOutcomes,
  closedBranches,
  runStatus,
  menuBoundary,
  now,
  onSession,
  onSessionAction,
  onToggleBranch,
  onReorderSession,
  onUnpinSession,
}: SidebarSessionRowProps) {
  const { t, locale } = useUiTranslation('navigation');
  const [dragging, setDragging] = useState(false);
  const [dropPosition, setDropPosition] = useState<DropPosition | null>(null);
  const active = bySession.get(session.id);
  const archived = session.status === 'archived';
  const unseen = selected === session.id ? undefined : unseenOutcomes[session.id];
  const status = active?.status ?? unseen ?? 'idle';
  const statusLabel = runStatus[status] ?? t('status.idle');
  const updatedAt = new Date(session.updatedAt);
  const branchLabel = priorVersion
    ? t('session.priorVersion')
    : session.fork && !session.fork.kind
      ? t('session.branch')
      : undefined;
  const BranchIcon = priorVersion ? History : GitBranch;
  const dot =
    archived || status === 'idle' ? null : (
      <span className="sidebar-session-status" title={statusLabel} aria-hidden="true" />
    );
  const hasChildren = children.length > 0;
  const revealSelected =
    selectedPath.includes(session.id) && closedBranches.get(session.id) !== selected;
  const expanded =
    hasChildren && (Boolean(filter) || revealSelected || !closedBranches.has(session.id));
  const branchGroupId = `${treeId}-branches-${session.id}`;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const canDrag = depth === 0 && !filter && Boolean(groupId && onReorderSession);

  const handleDragStart = (event: DragEvent<HTMLDivElement>) => {
    if (!canDrag || !groupId) return;
    const payload: DraggedSessionPayload = { groupId, sessionId: session.id };
    activeSessionDrag = payload;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(SESSION_DRAG_MIME, JSON.stringify(payload));
    event.dataTransfer.setData('text/plain', session.title);
    setDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!canDrag || !groupId) return;
    const dragged = activeSessionDrag;
    if (!dragged || dragged.groupId !== groupId || dragged.sessionId === session.id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const pos: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    if (pos !== dropPosition) setDropPosition(pos);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDropPosition(null);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!canDrag || !groupId || !onReorderSession) return;
    const dragged = activeSessionDrag;
    setDropPosition(null);
    if (!dragged || dragged.groupId !== groupId || dragged.sessionId === session.id) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const pos: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    activeSessionDrag = null;
    onReorderSession(dragged.sessionId, session.id, pos);
  };

  const handleDragEnd = () => {
    activeSessionDrag = null;
    setDragging(false);
    setDropPosition(null);
  };

  return (
    <li data-session-node={session.id} data-overflow-selected={overflowSelected || undefined}>
      <div
        className="history-node-row sidebar-session-row"
        data-selected={selected === session.id || undefined}
        data-status={archived ? undefined : status}
        data-has-children={hasChildren || undefined}
        data-has-status={Boolean(dot) || undefined}
        data-pinned={pinned || undefined}
        data-dragging={dragging || undefined}
        data-drop-position={dropPosition ?? undefined}
        draggable={canDrag}
        onDragStart={canDrag ? handleDragStart : undefined}
        onDragOver={canDrag ? handleDragOver : undefined}
        onDragLeave={canDrag ? handleDragLeave : undefined}
        onDrop={canDrag ? handleDrop : undefined}
        onDragEnd={canDrag ? handleDragEnd : undefined}
      >
        {hasChildren ? (
          <Button
            size="icon-sm"
            variant="ghost"
            className="history-disclosure"
            aria-expanded={expanded}
            aria-controls={branchGroupId}
            aria-label={t(expanded ? 'session.collapseBranches' : 'session.expandBranches', {
              title: session.title,
            })}
            title={t(expanded ? 'session.collapseBranches' : 'session.expandBranches', {
              title: session.title,
            })}
            disabled={Boolean(filter)}
            onClick={() => onToggleBranch(session.id, expanded)}
          >
            <Chevron data-icon="inline-start" aria-hidden="true" />
            {dot}
          </Button>
        ) : null}
        <button
          type="button"
          className={cn('history-item', selected === session.id && 'selected')}
          aria-current={selected === session.id ? 'page' : undefined}
          onClick={() => onSession(session.id)}
        >
          {hasChildren ? null : dot}
          <span className="history-title truncate" title={session.title}>
            {session.title}
          </span>
          <span className="history-meta">
            {pinned ? (
              <span
                className="history-meta-icon sidebar-session-pin"
                title={t('sidebar.pinnedSession')}
              >
                <Pin aria-hidden="true" />
                <span className="sr-only">{t('sidebar.pinnedSession')}</span>
              </span>
            ) : null}
            {branchLabel ? (
              <span className="history-meta-icon" title={branchLabel}>
                <BranchIcon aria-hidden="true" />
                <span className="sr-only">{branchLabel}</span>
              </span>
            ) : null}
            {archived ? (
              <span className="history-meta-icon" title={t('session.archived')}>
                <Archive aria-hidden="true" />
                <span className="sr-only">{t('session.archived')}</span>
              </span>
            ) : (
              <time dateTime={session.updatedAt} title={updatedAt.toLocaleString(locale)}>
                {formatSessionTime(updatedAt, now, locale)}
              </time>
            )}
          </span>
          {archived ? null : <span className="sr-only">{statusLabel}</span>}
        </button>
        {onSessionAction ? (
          <SidebarSessionMenu
            session={session}
            onAction={onSessionAction}
            boundary={menuBoundary}
            pinned={pinned}
            onUnpin={onUnpinSession ? () => onUnpinSession(session.id) : undefined}
          />
        ) : null}
      </div>
      {hasChildren ? (
        <ul
          id={branchGroupId}
          className="history-tree history-branches"
          data-indent={depth < 3 || undefined}
          hidden={!expanded}
        >
          {expanded
            ? children.map((child) => (
                <SidebarSessionRow
                  key={child.session.id}
                  node={child}
                  selected={selected}
                  selectedPath={selectedPath}
                  filter={filter}
                  treeId={treeId}
                  depth={depth + 1}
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
              ))
            : null}
        </ul>
      ) : null}
    </li>
  );
});
