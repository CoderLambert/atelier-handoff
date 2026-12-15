/**
 * @file 渲染项目工单看板的单个状态列，支持「已完成」列一键折叠为 44px 窄竖条。
 * @implementation 封装列头计数、拖拽投放高亮、轻量化空态与待办列快捷新建入口，保持折叠态仍可接收拖拽流转。
 * @updated 2026-12-14T23:06:00-08:00
 */
import type { DragEvent } from 'react';
import { ChevronLeft, ChevronsRight, Plus } from 'lucide-react';
import type { TicketDetail, TicketStatus } from '@shared/tickets/types';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import type { TicketActionName } from '@/use-query/tickets/use-ticket-action';
import { TicketCard } from './ticket-card';

export interface TicketColumnProps {
  status: Exclude<TicketStatus, 'canceled'>;
  label: string;
  dotClass: string;
  items: readonly TicketDetail[];
  projectNames: ReadonlyMap<string, string>;
  nowMs: number;
  selectedTicketId: string | null;
  busy: boolean;
  dragOver: boolean;
  collapsible?: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onNewTicket?: () => void;
  onSelect: (ticketId: string) => void;
  onQuickAction: (ticketId: string, action: TicketActionName) => void;
  onDragStart: (ticketId: string, event: DragEvent<HTMLDivElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: () => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
}

export function TicketColumn({
  status,
  label,
  dotClass,
  items,
  projectNames,
  nowMs,
  selectedTicketId,
  busy,
  dragOver,
  collapsible,
  collapsed,
  onToggleCollapse,
  onNewTicket,
  onSelect,
  onQuickAction,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
}: TicketColumnProps) {
  const { t } = useUiTranslation('tickets');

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
        <button
          type="button"
          className="tickets-column-rail-btn"
          aria-label={t('board.expandDone', { count: items.length })}
          title={t('board.expandDone', { count: items.length })}
          onClick={onToggleCollapse}
        >
          <ChevronLeft size={14} aria-hidden="true" />
          <span className={cn('tickets-column-dot', dotClass)} />
          <span className="tickets-column-rail-label">{`${label} · ${items.length}`}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className={cn('tickets-column', dragOver && 'is-drag-over')}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="tickets-column-header">
        <div className="tickets-column-title">
          <span className={cn('tickets-column-dot', dotClass)} />
          <span>{label}</span>
        </div>
        <div className="tickets-column-header-actions">
          <span className="tickets-column-count">{items.length}</span>
          {collapsible && onToggleCollapse ? (
            <button
              type="button"
              className="tickets-column-collapse-btn"
              aria-label={t('board.collapseDone')}
              title={t('board.collapseDone')}
              onClick={onToggleCollapse}
            >
              <ChevronsRight size={14} aria-hidden="true" />
            </button>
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
              busy={busy}
              onSelect={onSelect}
              onQuickAction={onQuickAction}
              onDragStart={onDragStart}
            />
          ))
        ) : (
          <div className="tickets-column-empty">
            <span>{t('board.emptyColumn', { label })}</span>
            {status === 'backlog' && onNewTicket ? (
              <Button type="button" variant="outline" size="xs" onClick={onNewTicket}>
                <Plus size={13} aria-hidden="true" />
                {t('board.newTicket')}
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
