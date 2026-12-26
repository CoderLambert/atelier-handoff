/**
 * @file 实现项目工单 5 列看板、筛选、拖拽流转、快捷键与弹窗编排。
 * @implementation 支持按项目/关键词/待介入筛选、卡片跨列拖拽（拦截待审批防绕过）、单行快捷动作与新建/已取消弹窗。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import type { TicketDetail, TicketStatus } from '@shared/tickets/types';
import type { Snapshot } from '@/api/types';
import type { Project } from '@shared/types';
import { Button } from '@components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog';
import { Input } from '@components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { cn } from '@components/ui/utils';
import { subscribeWorkspaceCommand } from '@/utils/workspace-commands';
import { useUiTranslation } from '@/i18n';
import { useCreateTicket } from '@/use-query/tickets/use-create-ticket';
import { useTicketAction, type TicketActionName } from '@/use-query/tickets/use-ticket-action';
import { useTickets } from '@/use-query/tickets/use-tickets';
import { CreateTicketDialog } from './create-ticket-dialog';
import { TicketColumn } from './ticket-column';
import { TicketDrawer } from './ticket-drawer';
import './tickets.css';

export interface TicketsWorkspaceProps {
  projects: readonly Project[];
  activeProjectId?: string;
  active: boolean;
  onOpenWorktreeSettings?: () => void;
  isGitEnabledForProject?: (projectId: string) => boolean;
  onOpenGitWorktrees?: (projectId: string) => void;
  renderSessionChat?: (snapshot: Snapshot, onError: (message: string) => void) => ReactNode;
}

const BOARD_COLUMNS: ReadonlyArray<{
  status: Exclude<TicketStatus, 'canceled'>;
  labelKey:
    | 'status.backlog'
    | 'status.inProgress'
    | 'status.needsAttention'
    | 'status.inReview'
    | 'status.done';
  dotClass: string;
}> = [
  { status: 'backlog', labelKey: 'status.backlog', dotClass: '' },
  { status: 'in_progress', labelKey: 'status.inProgress', dotClass: 'is-progress' },
  { status: 'needs_attention', labelKey: 'status.needsAttention', dotClass: 'is-attention' },
  { status: 'in_review', labelKey: 'status.inReview', dotClass: '' },
  { status: 'done', labelKey: 'status.done', dotClass: 'is-done' },
];

export default function TicketsWorkspace({
  projects,
  activeProjectId,
  active,
  onOpenWorktreeSettings,
  isGitEnabledForProject,
  onOpenGitWorktrees,
  renderSessionChat,
}: TicketsWorkspaceProps) {
  const { t } = useUiTranslation('tickets');
  const [projectFilter, setProjectFilter] = useState<string>(() =>
    activeProjectId && projects.some((project) => project.id === activeProjectId)
      ? activeProjectId
      : 'all',
  );
  const [manualProjectFilter, setManualProjectFilter] = useState(false);
  const [search, setSearch] = useState('');
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [canceledOpen, setCanceledOpen] = useState(false);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [openFixOnSelect, setOpenFixOnSelect] = useState(false);
  const [doneCollapsed, setDoneCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEYS.ticketsDoneCollapsed) === '1';
    } catch {
      return false;
    }
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<TicketStatus | null>(null);
  const [notice, setNotice] = useState<{ text: string; isOverlap?: boolean } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!active) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => {
    if (projectFilter !== 'all' && !projects.some((project) => project.id === projectFilter)) {
      setProjectFilter('all');
      setManualProjectFilter(false);
      return;
    }
    if (manualProjectFilter) return;
    if (activeProjectId && projects.some((project) => project.id === activeProjectId)) {
      setProjectFilter(activeProjectId);
    } else if (!activeProjectId) {
      setProjectFilter('all');
    }
  }, [activeProjectId, manualProjectFilter, projectFilter, projects]);

  const query = useTickets(projectFilter === 'all' ? undefined : projectFilter, active);
  const createTicket = useCreateTicket();
  const ticketAction = useTicketAction();

  const allTickets = useMemo(() => query.data?.tickets ?? [], [query.data?.tickets]);
  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects],
  );
  const activeProject = useMemo(
    () =>
      activeProjectId ? projects.find((project) => project.id === activeProjectId) : undefined,
    [activeProjectId, projects],
  );

  const canceledTickets = useMemo(
    () => allTickets.filter((ticket) => ticket.status === 'canceled'),
    [allTickets],
  );
  const attentionCount = useMemo(
    () => allTickets.filter((ticket) => ticket.status === 'needs_attention').length,
    [allTickets],
  );
  const runningCount = useMemo(
    () => allTickets.filter((ticket) => ticket.status === 'in_progress').length,
    [allTickets],
  );
  const nextSeq = useMemo(
    () => Math.max(0, ...allTickets.map((ticket) => ticket.seq)) + 1,
    [allTickets],
  );

  const filteredTickets = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return allTickets.filter((ticket) => {
      if (ticket.status === 'canceled') return false;
      if (onlyAttention && ticket.status !== 'needs_attention') return false;
      if (!keyword) return true;
      const proj = projectNames.get(ticket.projectId) ?? '';
      return `${ticket.code} ${ticket.title} ${ticket.branch} ${proj}`
        .toLowerCase()
        .includes(keyword);
    });
  }, [allTickets, onlyAttention, projectNames, search]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'Escape' && selectedTicketId) {
        setSelectedTicketId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const unsubscribe = subscribeWorkspaceCommand((command) => {
      if (createOpen || canceledOpen || selectedTicketId) return;
      if (command === 'tickets.create' && projects.length > 0) {
        setCreateOpen(true);
      } else if (command === 'tickets.search') {
        searchInputRef.current?.focus();
      }
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unsubscribe();
    };
  }, [active, canceledOpen, createOpen, projects.length, selectedTicketId]);

  const selectedTicket = useMemo(
    () => allTickets.find((ticket) => ticket.id === selectedTicketId) ?? null,
    [allTickets, selectedTicketId],
  );

  const runAction = async (id: string, action: TicketActionName, feedback?: string) => {
    setNotice(null);
    try {
      await ticketAction.mutateAsync({
        id,
        action,
        ...(feedback ? { payload: { feedback } } : {}),
      });
      if (action === 'cancel') {
        setSelectedTicketId(null);
      } else if (
        action === 'start' ||
        action === 'confirm-plan' ||
        action === 'skip-plan' ||
        action === 'review' ||
        action === 'fix'
      ) {
        setSelectedTicketId(id);
      }
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      const text = error instanceof Error ? error.message : t('board.loadFailed');
      const isOverlap =
        code === 'DIRECTORY_OVERLAP' || code === 'GIT_DIRECTORY_OVERLAP' || text.includes('重叠');
      setNotice({ text, isOverlap });
    }
  };

  const handleDragStart = (ticketId: string, event: DragEvent<HTMLDivElement>) => {
    setDraggingId(ticketId);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', ticketId);
  };

  const handleDropOnColumn = async (targetStatus: TicketStatus, event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragOverCol(null);
    const id = draggingId || event.dataTransfer.getData('text/plain');
    setDraggingId(null);
    const ticket: TicketDetail | undefined = allTickets.find((item) => item.id === id);
    if (!ticket || ticket.status === targetStatus) return;

    if (ticket.status === 'needs_attention' && ticket.attentionKind === 'permission') {
      setNotice({ text: t('board.permissionDragBlocked') });
      setSelectedTicketId(ticket.id);
      return;
    }
    if (ticket.status === 'backlog' && targetStatus === 'in_progress') {
      await runAction(ticket.id, 'start');
      return;
    }
    if (
      ticket.status === 'needs_attention' &&
      ticket.attentionKind === 'gate' &&
      targetStatus === 'in_progress'
    ) {
      await runAction(ticket.id, 'confirm-plan');
      return;
    }
    if (ticket.status === 'in_review' && targetStatus === 'done') {
      await runAction(ticket.id, 'accept');
      return;
    }
    if (ticket.status === 'in_review' && targetStatus === 'in_progress') {
      setOpenFixOnSelect(true);
      setSelectedTicketId(ticket.id);
    }
  };

  return (
    <section className="tickets-workspace" aria-label={t('board.title')}>
      <header className="tickets-topbar">
        <div className="tickets-topbar-group">
          <h1 className="tickets-topbar-title">{t('board.title')}</h1>
          <Select
            value={projectFilter}
            onValueChange={(value) => {
              setManualProjectFilter(value !== activeProjectId);
              setProjectFilter(value);
            }}
          >
            <SelectTrigger size="sm" aria-label={t('board.allProjects')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('board.allProjects')}</SelectItem>
              {activeProject ? (
                <SelectItem key={activeProject.id} value={activeProject.id}>
                  {t('board.currentProject', { name: activeProject.name })}
                </SelectItem>
              ) : null}
              {projects
                .filter((project) => project.id !== activeProject?.id)
                .map((project) => (
                  <SelectItem key={project.id} value={project.id}>
                    {project.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <Input
            ref={searchInputRef}
            className="tickets-search"
            type="search"
            value={search}
            placeholder={t('board.searchPlaceholder')}
            onChange={(event) => setSearch(event.target.value)}
          />
          {attentionCount > 0 ? (
            <button
              type="button"
              className={cn('tickets-attention-toggle', onlyAttention && 'is-active')}
              aria-pressed={onlyAttention}
              onClick={() => setOnlyAttention((prev) => !prev)}
            >
              {t('board.onlyAttention', { count: attentionCount })}
            </button>
          ) : null}
        </div>

        <div className="tickets-topbar-group">
          <span className={cn('tickets-pill-chip', runningCount > 0 && 'is-live')}>
            {t('board.runningCount', { count: runningCount })}
          </span>
          <Button type="button" variant="secondary" size="sm" onClick={() => setCanceledOpen(true)}>
            {t('board.canceled', { count: canceledTickets.length })}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={projects.length === 0}
            onClick={() => setCreateOpen(true)}
          >
            <Plus size={15} aria-hidden="true" />
            {t('board.newTicket')}
          </Button>
        </div>
      </header>

      {notice ? (
        <div className="tickets-notice-bar" role="alert">
          <span>{notice.text}</span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {notice.isOverlap && onOpenWorktreeSettings ? (
              <Button type="button" variant="outline" size="sm" onClick={onOpenWorktreeSettings}>
                {t('board.openWorktreeSettings')}
              </Button>
            ) : null}
            <Button type="button" variant="ghost" size="sm" onClick={() => setNotice(null)}>
              {t('drawer.close')}
            </Button>
          </div>
        </div>
      ) : null}

      {projects.length === 0 ? (
        <div className="p-6 text-sm text-[var(--ui-muted-foreground)]">
          {t('board.emptyProjects')}
        </div>
      ) : (
        <div className="tickets-board-scroll">
          <div className={cn('tickets-columns', doneCollapsed && 'is-done-collapsed')}>
            {BOARD_COLUMNS.map((col) => {
              const items = filteredTickets.filter((ticket) => ticket.status === col.status);
              const isDone = col.status === 'done';
              return (
                <TicketColumn
                  key={col.status}
                  status={col.status}
                  label={t(col.labelKey)}
                  dotClass={col.dotClass}
                  items={items}
                  projectNames={projectNames}
                  nowMs={nowMs}
                  selectedTicketId={selectedTicketId}
                  busy={ticketAction.isPending}
                  dragOver={dragOverCol === col.status}
                  collapsible={isDone}
                  collapsed={isDone && doneCollapsed}
                  onToggleCollapse={
                    isDone
                      ? () => {
                          const next = !doneCollapsed;
                          setDoneCollapsed(next);
                          try {
                            window.localStorage.setItem(
                              STORAGE_KEYS.ticketsDoneCollapsed,
                              next ? '1' : '0',
                            );
                          } catch {
                            // ignore storage quota / privacy mode errors
                          }
                        }
                      : undefined
                  }
                  onNewTicket={col.status === 'backlog' ? () => setCreateOpen(true) : undefined}
                  onSelect={(id) => {
                    setOpenFixOnSelect(false);
                    setSelectedTicketId(id);
                  }}
                  onQuickAction={(id, action) => void runAction(id, action)}
                  onDragStart={handleDragStart}
                  onDragOver={(event) => {
                    if (!draggingId) return;
                    event.preventDefault();
                    if (dragOverCol !== col.status) setDragOverCol(col.status);
                  }}
                  onDragLeave={() => {
                    if (dragOverCol === col.status) setDragOverCol(null);
                  }}
                  onDrop={(event) => void handleDropOnColumn(col.status, event)}
                />
              );
            })}
          </div>
        </div>
      )}

      <TicketDrawer
        ticket={selectedTicket}
        projectName={selectedTicket ? (projectNames.get(selectedTicket.projectId) ?? '') : ''}
        busy={ticketAction.isPending}
        initialFixOpen={openFixOnSelect}
        onClose={() => {
          setOpenFixOnSelect(false);
          setSelectedTicketId(null);
        }}
        onAction={runAction}
        isGitEnabledForProject={isGitEnabledForProject}
        onOpenGitWorktrees={onOpenGitWorktrees}
        renderSessionChat={renderSessionChat}
      />

      <CreateTicketDialog
        open={createOpen}
        projects={projects}
        defaultProjectId={
          projectFilter === 'all' ? (activeProjectId ?? projects[0]?.id) : projectFilter
        }
        nextSeq={nextSeq}
        submitting={createTicket.isPending}
        onOpenChange={setCreateOpen}
        onSubmit={async (input) => {
          setNotice(null);
          try {
            const result = await createTicket.mutateAsync(input);
            setCreateOpen(false);
            setSelectedTicketId(result.ticket.id);
          } catch (error) {
            setNotice({ text: error instanceof Error ? error.message : t('board.loadFailed') });
          }
        }}
      />

      <Dialog open={canceledOpen} onOpenChange={setCanceledOpen}>
        <DialogContent className="max-w-[520px]">
          <DialogHeader>
            <DialogTitle>{t('board.canceledTitle')}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {canceledTickets.length === 0 ? (
              <div className="tickets-column-empty">{t('board.canceledEmpty')}</div>
            ) : (
              canceledTickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--ui-border)] p-3"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">
                      {`${ticket.code} · ${ticket.title}`}
                    </div>
                    <div className="truncate text-xs text-[var(--ui-muted-foreground)]">
                      {`${projectNames.get(ticket.projectId) ?? ''} · ${ticket.branch}`}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={ticketAction.isPending}
                    onClick={() => void runAction(ticket.id, 'restore')}
                  >
                    {t('action.restore')}
                  </Button>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
