/**
 * @file 记忆化渲染侧栏单条会话及分支树节点。
 * @implementation 支持 agy 风格单行紧凑与双行项目副标题两种模式、定时任务专属微标、相对时间开关与父级托管拖拽排序。
 * @updated 2026-12-02T06:16:00-06:00
 */
import { memo, useEffect, useState, type DragEvent } from 'react';
import type { Transition } from 'motion/react';
import * as m from 'motion/react-m';
import {
  Archive,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Folder,
  GitBranch,
  History,
  MessageSquare,
  Pin,
} from 'lucide-react';
import type { Run, RunStatus, Session } from '@shared/types';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import type { DropPosition } from '@features/sidebar';
import { formatSessionTime } from '@/utils/format';
import type { SessionNode } from '../session/tree';
import { SidebarSessionMenu, type SessionAction } from './session-menu';
import { AppTooltip } from '@components/ui/tooltip';

const SESSION_DRAG_MIME = 'application/x-atelier-session';
const ROW_LAYOUT_TRANSITION: Transition = {
  layout: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
};

export interface ActiveSessionDrag {
  readonly groupId: string;
  readonly sessionId: string;
}

export interface SessionProjectSubtitle {
  readonly label: string;
  readonly standalone: boolean;
}

export interface SidebarSessionRowProps {
  readonly node: SessionNode;
  readonly groupId?: string;
  readonly pinned?: boolean;
  readonly showPinBadge?: boolean;
  readonly overflowSelected?: boolean;
  readonly showRelativeTime?: boolean;
  readonly resolveProjectSubtitle?: (session: Session) => SessionProjectSubtitle | undefined;
  readonly canMoveUp?: boolean;
  readonly canMoveDown?: boolean;
  readonly activeSessionDrag?: ActiveSessionDrag | null;
  readonly dragClearSeq?: number;
  readonly layoutDependency?: string;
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
  readonly onSessionDragStart?: (drag: ActiveSessionDrag) => void;
  readonly onDragEndAll?: () => void;
  readonly onReorderSession?: (draggedId: string, targetId: string, position: DropPosition) => void;
  readonly onPinSession?: (sessionId: string) => void;
  readonly onUnpinSession?: (sessionId: string) => void;
  readonly onMoveSession?: (sessionId: string, direction: 'up' | 'down') => void;
}

export const SidebarSessionRow = memo(function SidebarSessionRow({
  node: { session, children, priorVersion },
  groupId,
  pinned = false,
  showPinBadge = false,
  overflowSelected = false,
  showRelativeTime = true,
  resolveProjectSubtitle,
  canMoveUp = false,
  canMoveDown = false,
  activeSessionDrag = null,
  dragClearSeq = 0,
  layoutDependency,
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
  onSessionDragStart,
  onDragEndAll,
  onReorderSession,
  onPinSession,
  onUnpinSession,
  onMoveSession,
}: SidebarSessionRowProps) {
  const { t, locale } = useUiTranslation('navigation');
  const [dragging, setDragging] = useState(false);
  const [dropPosition, setDropPosition] = useState<DropPosition | null>(null);

  useEffect(() => {
    setDragging(false);
    setDropPosition(null);
  }, [dragClearSeq]);

  const active = bySession.get(session.id);
  const archived = session.status === 'archived';
  const scheduled = session.origin === 'schedule';
  const unseen = selected === session.id ? undefined : unseenOutcomes[session.id];
  const status = active?.status ?? unseen ?? 'idle';
  const statusLabel = runStatus[status] ?? t('status.idle');
  const updatedAt = new Date(session.updatedAt);
  const subtitle = resolveProjectSubtitle?.(session);
  const branchLabel = priorVersion
    ? t('session.priorVersion')
    : session.fork && !session.fork.kind
      ? t('session.branch')
      : undefined;
  const BranchIcon = priorVersion ? History : GitBranch;
  const SubtitleIcon = subtitle?.standalone ? MessageSquare : Folder;
  const dot =
    archived || status === 'idle' ? null : (
      <AppTooltip content={statusLabel} side="top">
        <span className="sidebar-session-status" aria-hidden="true" />
      </AppTooltip>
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
    const payload: ActiveSessionDrag = { groupId, sessionId: session.id };
    onSessionDragStart?.(payload);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(SESSION_DRAG_MIME, JSON.stringify(payload));
    event.dataTransfer.setData('text/plain', session.title);
    setDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!canDrag || !groupId || !activeSessionDrag) return;
    if (activeSessionDrag.groupId !== groupId || activeSessionDrag.sessionId === session.id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const pos: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    if (pos !== dropPosition) setDropPosition(pos);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    const related = event.relatedTarget;
    if (!(related instanceof Node) || !event.currentTarget.contains(related)) {
      setDropPosition(null);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!canDrag || !groupId || !onReorderSession || !activeSessionDrag) return;
    setDropPosition(null);
    if (activeSessionDrag.groupId !== groupId || activeSessionDrag.sessionId === session.id) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const pos: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    const draggedId = activeSessionDrag.sessionId;
    onDragEndAll?.();
    onReorderSession(draggedId, session.id, pos);
  };

  const handleDragEnd = () => {
    onDragEndAll?.();
    setDragging(false);
    setDropPosition(null);
  };

  const showMeta = Boolean(branchLabel || archived || showRelativeTime);

  return (
    <m.li
      layout={dragging ? false : 'position'}
      layoutDependency={layoutDependency}
      transition={ROW_LAYOUT_TRANSITION}
      data-session-node={session.id}
      data-overflow-selected={overflowSelected || undefined}
    >
      <div
        className="history-node-row sidebar-session-row"
        data-selected={selected === session.id || undefined}
        data-status={archived ? undefined : status}
        data-has-children={hasChildren || undefined}
        data-has-status={Boolean(dot) || undefined}
        data-multiline={Boolean(subtitle) || undefined}
        data-scheduled={scheduled || undefined}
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
          <AppTooltip
            content={t(expanded ? 'session.collapseBranches' : 'session.expandBranches', {
              title: session.title,
            })}
            side="top"
          >
            <Button
              size="icon-sm"
              variant="ghost"
              className="history-disclosure"
              aria-expanded={expanded}
              aria-controls={branchGroupId}
              aria-label={t(expanded ? 'session.collapseBranches' : 'session.expandBranches', {
                title: session.title,
              })}

              disabled={Boolean(filter)}
              onClick={() => onToggleBranch(session.id, expanded)}
            >
              <Chevron data-icon="inline-start" aria-hidden="true" />
              {dot}
            </Button>
          </AppTooltip>
        ) : null}
        <button
          type="button"
          className={cn('history-item', selected === session.id && 'selected')}
          aria-current={selected === session.id ? 'page' : undefined}
          onClick={() => onSession(session.id)}
        >
          {hasChildren ? null : dot}
          <span className="history-item-main">
            <span className="history-title-wrap">
              {pinned && showPinBadge ? (
                <AppTooltip content={t('sidebar.pinnedSession')} side="top">
                  <span className="sidebar-session-pin">
                    <Pin aria-hidden="true" />
                    <span className="sr-only">{t('sidebar.pinnedSession')}</span>
                  </span>
                </AppTooltip>
              ) : null}
              {scheduled ? (
                <AppTooltip content={t('session.scheduled')} side="top">
                  <span className="sidebar-session-schedule-badge">
                    <CalendarClock aria-hidden="true" />
                    <span className="sr-only">{t('session.scheduled')}</span>
                  </span>
                </AppTooltip>
              ) : null}
              <AppTooltip content={session.title} side="top">
                <span className="history-title truncate">{session.title}</span>
              </AppTooltip>
            </span>
            {subtitle ? (
              <AppTooltip content={subtitle.label} side="top">
                <span className="sidebar-session-subtitle">
                  <SubtitleIcon aria-hidden="true" />
                  <span className="truncate">{subtitle.label}</span>
                </span>
              </AppTooltip>
            ) : null}
          </span>
          {showMeta ? (
            <span className="history-meta">
              {branchLabel ? (
                <AppTooltip content={branchLabel} side="top">
                  <span className="history-meta-icon">
                    <BranchIcon aria-hidden="true" />
                    <span className="sr-only">{branchLabel}</span>
                  </span>
                </AppTooltip>
              ) : null}
              {archived ? (
                <AppTooltip content={t('session.archived')} side="top">
                  <span className="history-meta-icon">
                    <Archive aria-hidden="true" />
                    <span className="sr-only">{t('session.archived')}</span>
                  </span>
                </AppTooltip>
              ) : showRelativeTime ? (
                <AppTooltip content={updatedAt.toLocaleString(locale)} side="top">
                  <time dateTime={session.updatedAt}>
                    {formatSessionTime(updatedAt, now, locale)}
                  </time>
                </AppTooltip>
              ) : null}
            </span>
          ) : null}
          {archived ? null : <span className="sr-only">{statusLabel}</span>}
        </button>
        {onSessionAction ? (
          <SidebarSessionMenu
            session={session}
            onAction={onSessionAction}
            boundary={menuBoundary}
            pinned={pinned}
            canReorder={canDrag}
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
            onPin={onPinSession ? () => onPinSession(session.id) : undefined}
            onUnpin={onUnpinSession ? () => onUnpinSession(session.id) : undefined}
            onMove={onMoveSession ? (direction) => onMoveSession(session.id, direction) : undefined}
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
                  showRelativeTime={showRelativeTime}
                  resolveProjectSubtitle={resolveProjectSubtitle}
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
    </m.li>
  );
});
