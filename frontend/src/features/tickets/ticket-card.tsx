/**
 * @file 渲染项目工单看板卡片（含三段进度条、拖拽与单行快捷操作）。
 * @implementation 展示编号、标题、项目与分支/Worktree 标识、三段进度条及状态对应的单行快捷动作按钮。
 * @updated 2026-12-07T07:33:00-06:00
 */
import type { DragEvent } from 'react';
import type { TicketDetail, TicketStage } from '@shared/tickets/types';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import type { TicketActionName } from '@/use-query/tickets/use-ticket-action';

export interface TicketCardProps {
  ticket: TicketDetail;
  projectName: string;
  selected: boolean;
  busy: boolean;
  onSelect: (ticketId: string) => void;
  onQuickAction: (ticketId: string, action: TicketActionName) => void;
  onDragStart: (ticketId: string, event: DragEvent<HTMLDivElement>) => void;
}

function stageTone(stage: TicketStage): string {
  if (stage.status === 'completed') return 'is-completed';
  if (stage.status === 'running' || stage.status === 'queued') return 'is-running';
  if (
    stage.status === 'awaiting_gate' ||
    stage.status === 'awaiting_permission' ||
    stage.status === 'failed'
  ) {
    return 'is-attention';
  }
  return '';
}

export function TicketCard({
  ticket,
  projectName,
  selected,
  busy,
  onSelect,
  onQuickAction,
  onDragStart,
}: TicketCardProps) {
  const { t } = useUiTranslation('tickets');
  const coreStages = ticket.stages.slice(0, 3);
  const fixCount = ticket.stages.filter((stage) => stage.kind === 'fix').length;

  const attentionText =
    ticket.attentionKind === 'gate'
      ? t('attention.gate')
      : ticket.attentionKind === 'permission'
        ? t('attention.permission')
        : ticket.attentionKind === 'error'
          ? t('attention.error')
          : null;

  const quickAction: { label: string; action?: TicketActionName; openOnly?: boolean } | null =
    ticket.status === 'backlog'
      ? { label: t('action.start'), action: 'start' }
      : ticket.status === 'in_progress'
        ? { label: t('action.inspectExecution'), openOnly: true }
        : ticket.status === 'needs_attention' && ticket.attentionKind === 'gate'
          ? { label: t('action.confirmPlan'), action: 'confirm-plan' }
          : ticket.status === 'needs_attention' && ticket.attentionKind === 'permission'
            ? { label: t('action.reviewApproval'), openOnly: true }
            : ticket.status === 'needs_attention' && ticket.attentionKind === 'error'
              ? { label: t('action.retry'), action: 'start' }
              : ticket.status === 'in_review'
                ? { label: t('action.accept'), action: 'accept' }
                : ticket.status === 'done' && ticket.useWorktree && !ticket.worktreeCleaned
                  ? { label: t('action.cleanupWorktree'), action: 'cleanup-worktree' }
                  : null;

  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      className={cn(
        'ticket-card',
        ticket.status === 'needs_attention' && 'is-attention',
        selected && 'is-selected',
      )}
      onClick={() => onSelect(ticket.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(ticket.id);
        }
      }}
      onDragStart={(event) => onDragStart(ticket.id, event)}
    >
      <div className="ticket-card-top">
        <span className="ticket-card-code">{ticket.code}</span>
        {attentionText ? (
          <span className="ticket-tag is-warning">{attentionText}</span>
        ) : ticket.status === 'done' && ticket.worktreeCleaned ? (
          <span className="ticket-tag is-worktree">{t('card.worktreeCleaned')}</span>
        ) : null}
      </div>

      <div className="ticket-card-title">{ticket.title}</div>

      <div className="ticket-card-tags">
        <span className="ticket-tag">{projectName}</span>
        <span className="ticket-tag is-mono">{ticket.branch}</span>
        <span className={cn('ticket-tag', ticket.useWorktree && 'is-worktree')}>
          {ticket.useWorktree ? t('card.worktree') : t('card.inPlace')}
        </span>
        {fixCount > 0 ? (
          <span className="ticket-tag is-warning">{t('card.fixCount', { count: fixCount })}</span>
        ) : null}
      </div>

      <div className="ticket-stage-track">
        {coreStages.map((stage) => (
          <div key={stage.id} className={cn('ticket-stage-seg', stageTone(stage))}>
            <div className="ticket-stage-bar" />
            <div className="ticket-stage-label">
              <span>{stage.label}</span>
              {stage.status === 'skipped' ? <span>{t('stage.skipped')}</span> : null}
            </div>
          </div>
        ))}
      </div>

      {quickAction ? (
        <div className="ticket-card-footer">
          <span className="ticket-card-hint">{t('card.dragHint')}</span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={(event) => {
              event.stopPropagation();
              if (quickAction.openOnly || !quickAction.action) {
                onSelect(ticket.id);
                return;
              }
              onQuickAction(ticket.id, quickAction.action);
            }}
          >
            {quickAction.label}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
