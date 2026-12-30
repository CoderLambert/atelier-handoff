/**
 * @file 渲染项目工单看板卡片（两层信息结构、hover 拖拽手柄、拖拽态、三段进度条与紧凑快捷动作）。
 * @implementation 合并项目/编号眉标与分支/Worktree 紧凑胶囊，强化卡片阴影层级、tabular-nums 时间戳与 xs 快捷按钮。
 * @updated 2026-12-29T22:40:00-08:00
 */
import type { DragEvent } from 'react';
import { GitBranch, GripVertical } from 'lucide-react';
import type { TicketDetail, TicketStage } from '@shared/tickets/types';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import type { TicketActionName } from '@/use-query/tickets/use-ticket-action';
import { AppTooltip } from '@components/ui/tooltip';

export interface TicketCardProps {
  ticket: TicketDetail;
  projectName: string;
  nowMs: number;
  selected: boolean;
  dragging?: boolean;
  busy: boolean;
  onSelect: (ticketId: string) => void;
  onQuickAction: (ticketId: string, action: TicketActionName) => void;
  onDragStart: (ticketId: string, event: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
}

function stageTone(stage: TicketStage): string {
  if (stage.status === 'completed') return 'is-completed';
  if (stage.status === 'skipped') return 'is-skipped';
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

const rtfCache = new Map<string, Intl.RelativeTimeFormat>();

function getRelativeTimeFormat(locale: string): Intl.RelativeTimeFormat {
  let formatter = rtfCache.get(locale);
  if (!formatter) {
    formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    rtfCache.set(locale, formatter);
  }
  return formatter;
}

function formatTicketRelativeTime(iso: string, locale: string, nowMs: number): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.round((ts - nowMs) / 1000);
  const abs = Math.abs(diffSec);
  const rtf = getRelativeTimeFormat(locale);
  if (abs < 60) return rtf.format(diffSec, 'second');
  const diffMin = Math.round(diffSec / 60);
  if (Math.abs(diffMin) < 60) return rtf.format(diffMin, 'minute');
  const diffHour = Math.round(diffMin / 60);
  if (Math.abs(diffHour) < 24) return rtf.format(diffHour, 'hour');
  const diffDay = Math.round(diffHour / 24);
  return rtf.format(diffDay, 'day');
}

export function TicketCard({
  ticket,
  projectName,
  nowMs,
  selected,
  dragging = false,
  busy,
  onSelect,
  onQuickAction,
  onDragStart,
  onDragEnd,
}: TicketCardProps) {
  const { t, locale } = useUiTranslation('tickets');
  const coreStages = ticket.stages.slice(0, 3);
  const fixCount = ticket.stages.filter((stage) => stage.kind === 'fix').length;
  const updatedLabel = formatTicketRelativeTime(ticket.updatedAt, locale, nowMs);
  const eyebrow = projectName ? `${projectName} · ${ticket.code}` : ticket.code;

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
        dragging && 'is-dragging',
      )}
      onClick={() => onSelect(ticket.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(ticket.id);
        }
      }}
      onDragStart={(event) => onDragStart(ticket.id, event)}
      onDragEnd={() => onDragEnd?.()}
    >
      <div className="ticket-card-top">
        <div className="ticket-card-eyebrow-group">
          <GripVertical className="ticket-card-grip" size={14} aria-hidden="true" />
          <AppTooltip content={eyebrow}>
            <span className="ticket-card-eyebrow">{eyebrow}</span>
          </AppTooltip>
        </div>
        {attentionText ? (
          <span className="ticket-tag is-warning">{attentionText}</span>
        ) : ticket.status === 'done' && ticket.worktreeCleaned ? (
          <span className="ticket-tag is-worktree">{t('card.worktreeCleaned')}</span>
        ) : null}
      </div>

      <div className="ticket-card-title">{ticket.title}</div>

      <div className="ticket-card-tags">
        <AppTooltip
          content={`${ticket.branch} · ${ticket.useWorktree ? t('card.worktree') : t('card.inPlace')}`}
        >
          <span className="ticket-meta-pill">
            <GitBranch size={12} aria-hidden="true" />
            <span className="truncate">{ticket.branch}</span>
            {ticket.useWorktree ? (
              <span className="ticket-wt-badge">{t('card.worktreeShort')}</span>
            ) : null}
          </span>
        </AppTooltip>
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

      {updatedLabel || quickAction ? (
        <div className="ticket-card-footer">
          <AppTooltip content={ticket.updatedAt}>
            <span className="ticket-card-time tabular-nums">{updatedLabel}</span>
          </AppTooltip>
          {quickAction ? (
            <Button
              type="button"
              variant={ticket.status === 'needs_attention' ? 'default' : 'secondary'}
              size="xs"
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
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
