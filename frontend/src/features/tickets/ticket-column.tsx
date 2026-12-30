/**
 * @file 渲染项目工单看板的单个状态列，支持语境化空态卡片、列头快捷新建、筛选无匹配重置与「已完成」列折叠。
 * @implementation 按状态渲染语义图标与 tabular-nums 计数胶囊，区分真无数据与筛选无匹配态，保持折叠竖条可接收拖拽。
 * @updated 2026-12-29T22:40:00-08:00
 */
import type { DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronsRight,
  CircleDashed,
  Eye,
  LoaderCircle,
  Plus,
  RotateCcw,
} from 'lucide-react';
import type { TicketDetail, TicketStatus } from '@shared/tickets/types';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import type { TicketActionName } from '@/use-query/tickets/use-ticket-action';
import { TicketCard } from './ticket-card';
import { AppTooltip } from '@components/ui/tooltip';

export interface TicketColumnProps {
  status: Exclude<TicketStatus, 'canceled'>;
  label: string;
  dotClass: string;
  items: readonly TicketDetail[];
  projectNames: ReadonlyMap<string, string>;
  nowMs: number;
  selectedTicketId: string | null;
  draggingTicketId?: string | null;
  busy: boolean;
  dragOver: boolean;
  collapsible?: boolean;
  collapsed?: boolean;
  emptyHint?: string;
  hasActiveFilter?: boolean;
  onClearFilters?: () => void;
  onToggleCollapse?: () => void;
  onNewTicket?: () => void;
  onSelect: (ticketId: string) => void;
  onQuickAction: (ticketId: string, action: TicketActionName) => void;
  onDragStart: (ticketId: string, event: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: () => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
}

function ColumnStatusIcon({ status }: { status: Exclude<TicketStatus, 'canceled'> }) {
  if (status === 'in_progress') {
    return (
      <LoaderCircle className="tickets-column-icon is-progress" size={14} aria-hidden="true" />
    );
  }
  if (status === 'needs_attention') {
    return (
      <AlertCircle className="tickets-column-icon is-attention" size={14} aria-hidden="true" />
    );
  }
  if (status === 'in_review') {
    return <Eye className="tickets-column-icon is-review" size={14} aria-hidden="true" />;
  }
  if (status === 'done') {
    return <CheckCircle2 className="tickets-column-icon is-done" size={14} aria-hidden="true" />;
  }
  return <CircleDashed className="tickets-column-icon is-backlog" size={14} aria-hidden="true" />;
}

export function TicketColumn({
  status,
  label,
  dotClass,
  items,
  projectNames,
  nowMs,
  selectedTicketId,
  draggingTicketId,
  busy,
  dragOver,
  collapsible,
  collapsed,
  emptyHint,
  hasActiveFilter = false,
  onClearFilters,
  onToggleCollapse,
  onNewTicket,
  onSelect,
  onQuickAction,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
}: TicketColumnProps) {
  const { t } = useUiTranslation('tickets');
  const countToneClass =
    items.length > 0 && status === 'needs_attention'
      ? 'is-attention'
      : items.length > 0 && status === 'in_progress'
        ? 'is-progress'
        : items.length > 0 && status === 'in_review'
          ? 'is-review'
          : items.length > 0 && status === 'done'
            ? 'is-done'
            : '';

  if (collapsible && collapsed) {
    return (
      <div
        role="region"
        aria-label={t('board.expandDone', { count: items.length })}
        className={cn('tickets-column is-collapsed-rail', dragOver && 'is-drag-over')}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <AppTooltip content={t('board.expandDone', { count: items.length })}>
          <button
            type="button"
            className="tickets-column-rail-btn"
            aria-label={t('board.expandDone', { count: items.length })}
            onClick={onToggleCollapse}
          >
            <ChevronLeft size={14} aria-hidden="true" />
            <span className={cn('tickets-column-dot', dotClass)} aria-hidden="true" />
            <span className="tickets-column-rail-label tabular-nums">{`${label} · ${items.length}`}</span>
          </button>
        </AppTooltip>
      </div>
    );
  }

  return (
    <div
      className={cn('tickets-column', items.length === 0 && 'is-empty', dragOver && 'is-drag-over')}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="tickets-column-header">
        <div className="tickets-column-title">
          <ColumnStatusIcon status={status} />
          <span>{label}</span>
          <span className={cn('tickets-column-count tabular-nums', countToneClass)}>
            {items.length}
          </span>
        </div>
        <div className="tickets-column-header-actions">
          {status === 'backlog' && onNewTicket ? (
            <AppTooltip content={t('board.quickAddBacklog')}>
              <button
                type="button"
                className="tickets-column-add-btn"
                aria-label={t('board.quickAddBacklog')}
                onClick={onNewTicket}
              >
                <Plus size={14} aria-hidden="true" />
              </button>
            </AppTooltip>
          ) : null}
          {collapsible && onToggleCollapse ? (
            <AppTooltip content={t('board.collapseDone')}>
              <button
                type="button"
                className="tickets-column-collapse-btn"
                aria-label={t('board.collapseDone')}
                onClick={onToggleCollapse}
              >
                <ChevronsRight size={14} aria-hidden="true" />
              </button>
            </AppTooltip>
          ) : null}
        </div>
      </div>

      <div className="tickets-column-cards">
        {items.length ? (
          items.map((ticket) => (
            <TicketCard
              key={ticket.id}
              ticket={ticket}
              projectName={projectNames.get(ticket.projectId) ?? ''}
              nowMs={nowMs}
              selected={selectedTicketId === ticket.id}
              dragging={draggingTicketId === ticket.id}
              busy={busy}
              onSelect={onSelect}
              onQuickAction={onQuickAction}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
            />
          ))
        ) : (
          <div className={cn('tickets-column-empty-card', hasActiveFilter && 'is-filtered')}>
            <span className="tickets-column-empty-icon" aria-hidden="true">
              <ColumnStatusIcon status={status} />
            </span>
            <span className="tickets-column-empty-title">
              {hasActiveFilter ? t('board.noMatchColumn') : t('board.emptyColumn', { label })}
            </span>
            {hasActiveFilter && onClearFilters ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="tickets-column-reset-btn"
                onClick={onClearFilters}
              >
                <RotateCcw size={12} aria-hidden="true" />
                {t('board.clearFilters')}
              </Button>
            ) : (
              <>
                {emptyHint ? <span className="tickets-column-empty-hint">{emptyHint}</span> : null}
                {status === 'backlog' && onNewTicket ? (
                  <Button type="button" variant="outline" size="xs" onClick={onNewTicket}>
                    <Plus size={13} aria-hidden="true" />
                    {t('board.newTicket')}
                  </Button>
                ) : null}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
