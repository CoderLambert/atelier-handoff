/**
 * @file 渲染项目工单右侧详情抽屉、阶段动作栏、复用主会话流与真实 Git Diff 视图。
 * @implementation 通过工作区注入的 SessionChat 完整复用主会话 Markdown、工具轨迹、审批与富输入器，同时提供阶段切换、Gate 审批、打回 Fix、Diff 审阅与 Worktree 清理。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Copy, GitMerge, Play, X } from 'lucide-react';
import type { TicketDetail } from '@shared/tickets/types';
import { cn } from '@components/ui/utils';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import type { Snapshot } from '@/api/types';
import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';
import type { TicketActionName } from '@/use-query/tickets/use-ticket-action';
import { captureReturnFocus, focusDrawerSurface, restoreReturnFocus } from './drawer-focus';
import { TicketDiffView } from './ticket-diff-view';
import './ticket-drawer.css';
import { AppTooltip } from '@components/ui/tooltip';

export interface TicketDrawerProps {
  ticket: TicketDetail | null;
  projectName: string;
  busy: boolean;
  initialFixOpen?: boolean;
  onClose: () => void;
  onAction: (id: string, action: TicketActionName, feedback?: string) => Promise<void>;
  isGitEnabledForProject?: (projectId: string) => boolean;
  onOpenGitWorktrees?: (projectId: string) => void;
  renderSessionChat?: (snapshot: Snapshot, onError: (message: string) => void) => ReactNode;
}

export function TicketDrawer({
  ticket,
  projectName,
  busy,
  initialFixOpen = false,
  onClose,
  onAction,
  isGitEnabledForProject,
  onOpenGitWorktrees,
  renderSessionChat,
}: TicketDrawerProps) {
  const { t } = useUiTranslation('tickets');
  const [stageIdx, setStageIdx] = useState(0);
  const [drawerTab, setDrawerTab] = useState<'session' | 'diff'>('session');
  const [fixOpen, setFixOpen] = useState(initialFixOpen);
  const [fixFeedback, setFixFeedback] = useState('');
  const [copied, setCopied] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const activeStageIndex = ticket
    ? ticket.stages.findIndex(
        (s) =>
          s.status === 'running' ||
          s.status === 'queued' ||
          s.status === 'awaiting_gate' ||
          s.status === 'awaiting_permission' ||
          s.status === 'failed',
      )
    : -1;
  const activeStageId = activeStageIndex >= 0 ? ticket?.stages[activeStageIndex]?.id : undefined;

  const ticketId = ticket?.id;
  const stageCount = ticket?.stages.length ?? 0;

  useEffect(() => {
    if (!ticketId) return;
    setDrawerTab('session');
    setFixOpen(initialFixOpen);
    setFixFeedback('');
    setChatError(null);
  }, [initialFixOpen, ticketId]);

  useEffect(() => {
    if (!ticketId) return;
    setStageIdx(activeStageIndex >= 0 ? activeStageIndex : Math.max(0, stageCount - 1));
  }, [ticketId, activeStageId, activeStageIndex, stageCount]);

  useEffect(() => {
    if (!ticketId) return;
    const returnFocusTarget = captureReturnFocus();
    focusDrawerSurface(panelRef.current);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      restoreReturnFocus(returnFocusTarget);
    };
  }, [onClose, ticketId]);

  const activeStage = ticket ? (ticket.stages[stageIdx] ?? ticket.stages[0]) : undefined;
  const sessionQuery = useSessionSnapshot(activeStage?.sessionId ?? undefined);
  const snapshot = sessionQuery.data;

  if (!ticket) return null;

  const copyBranch = () => {
    void navigator.clipboard?.writeText(ticket.branch).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const hasMetaStrip = Boolean(
    ticket.description || (activeStage?.status === 'failed' && activeStage.summary) || chatError,
  );

  return (
    <div
      className="ticket-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={ticket.title}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div ref={panelRef} tabIndex={-1} className="ticket-drawer-panel">
        <header className="ticket-drawer-header">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="ticket-card-code">{ticket.code}</span>
                <span className="ticket-tag">{projectName}</span>
                <AppTooltip content={t('drawer.copyBranch')}>
                  <button
                    type="button"
                    className="ticket-tag is-mono cursor-pointer border border-transparent hover:border-[var(--ui-primary)]"
                    onClick={copyBranch}
                  >
                    <span>{`${ticket.baseBranch} → ${ticket.branch}`}</span>
                    <Copy size={11} aria-hidden="true" />
                    {copied ? <span>{t('drawer.copied')}</span> : null}
                  </button>
                </AppTooltip>
              </div>
              <h2 className="mt-1.5 text-base font-semibold text-[var(--ui-foreground)]">
                {ticket.title}
              </h2>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('drawer.close')}
              onClick={onClose}
            >
              <X size={16} />
            </Button>
          </div>

          <div className="ticket-drawer-actions">
            <div className="flex flex-wrap items-center gap-2">
              {ticket.status === 'backlog' ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => void onAction(ticket.id, 'start')}
                >
                  {t('action.start')}
                </Button>
              ) : null}
              {ticket.status === 'needs_attention' && ticket.attentionKind === 'gate' ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => void onAction(ticket.id, 'confirm-plan')}
                  >
                    {t('action.confirmPlan')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => void onAction(ticket.id, 'skip-plan')}
                  >
                    {t('action.skipPlan')}
                  </Button>
                </>
              ) : null}
              {ticket.status === 'needs_attention' && ticket.attentionKind === 'error' ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => void onAction(ticket.id, 'start')}
                >
                  <Play size={14} aria-hidden="true" />
                  {t('action.retry')}
                </Button>
              ) : null}
              {ticket.status === 'in_progress' &&
              ticket.stages[0]?.kind === 'plan' &&
              ticket.stages[0]?.status === 'running' ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void onAction(ticket.id, 'skip-plan')}
                >
                  {t('action.skipPlan')}
                </Button>
              ) : null}
              {ticket.status === 'in_review' ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => void onAction(ticket.id, 'accept')}
                  >
                    {t('action.accept')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => void onAction(ticket.id, 'review')}
                  >
                    {t('action.review')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => setFixOpen((prev) => !prev)}
                  >
                    {t('action.fix')}
                  </Button>
                  {onOpenGitWorktrees &&
                  (!isGitEnabledForProject || isGitEnabledForProject(ticket.projectId)) ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenGitWorktrees(ticket.projectId)}
                    >
                      <GitMerge size={14} aria-hidden="true" />
                      {t('action.openGit')}
                    </Button>
                  ) : null}
                </>
              ) : null}
              {ticket.status === 'done' && ticket.useWorktree && !ticket.worktreeCleaned ? (
                <>
                  {onOpenGitWorktrees &&
                  (!isGitEnabledForProject || isGitEnabledForProject(ticket.projectId)) ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenGitWorktrees(ticket.projectId)}
                    >
                      <GitMerge size={14} aria-hidden="true" />
                      {t('action.openGit')}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => void onAction(ticket.id, 'cleanup-worktree')}
                  >
                    {t('action.cleanupWorktree')}
                  </Button>
                </>
              ) : null}
            </div>
            {ticket.status !== 'done' && ticket.status !== 'canceled' ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void onAction(ticket.id, 'cancel')}
              >
                {t('action.cancel')}
              </Button>
            ) : null}
          </div>

          {fixOpen ? (
            <div className="flex items-center gap-2">
              <Input
                value={fixFeedback}
                onChange={(event) => setFixFeedback(event.target.value)}
                placeholder={t('drawer.fixPlaceholder')}
              />
              <Button
                type="button"
                size="sm"
                disabled={busy || !fixFeedback.trim()}
                onClick={() => {
                  const text = fixFeedback.trim();
                  if (!text) return;
                  void onAction(ticket.id, 'fix', text);
                  setFixFeedback('');
                  setFixOpen(false);
                }}
              >
                {t('drawer.fixSubmit')}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setFixOpen(false)}>
                {t('drawer.cancelFix')}
              </Button>
            </div>
          ) : null}
        </header>

        <div className="ticket-drawer-stages">
          <div className="flex flex-wrap items-center gap-1.5">
            {ticket.stages.map((stage, idx) => (
              <button
                key={stage.id}
                type="button"
                className={cn('ticket-stage-tab', idx === stageIdx && 'is-active')}
                onClick={() => {
                  setStageIdx(idx);
                  setDrawerTab('session');
                }}
              >
                <span>{stage.label}</span>
                {stage.status === 'skipped' ? <span>{t('stage.skipped')}</span> : null}
              </button>
            ))}
          </div>
          <div className="ticket-drawer-mode-switch">
            <button
              type="button"
              className={cn('ticket-stage-tab', drawerTab === 'session' && 'is-active')}
              onClick={() => setDrawerTab('session')}
            >
              {t('drawer.tabSession')}
            </button>
            <button
              type="button"
              className={cn('ticket-stage-tab', drawerTab === 'diff' && 'is-active')}
              onClick={() => setDrawerTab('diff')}
            >
              {t('drawer.tabDiff')}
            </button>
          </div>
        </div>

        {drawerTab === 'diff' ? (
          <div className="ticket-drawer-body">
            {ticket.useWorktree && (!ticket.worktreeId || ticket.worktreeCleaned) ? (
              <div className="tickets-column-empty">{t('drawer.diffNoWorktree')}</div>
            ) : (
              <TicketDiffView
                projectId={ticket.projectId}
                treeId={ticket.worktreeId ?? ticket.projectId}
              />
            )}
          </div>
        ) : (
          <div className="ticket-drawer-body is-chat">
            {hasMetaStrip ? (
              <div className="ticket-drawer-meta-strip">
                {ticket.description ? (
                  <details className="ticket-drawer-desc">
                    <summary>{t('drawer.description')}</summary>
                    <div className="mt-1.5 whitespace-pre-wrap text-sm text-[var(--ui-foreground)]">
                      {ticket.description}
                    </div>
                  </details>
                ) : null}
                {activeStage?.status === 'failed' && activeStage.summary ? (
                  <div className="tickets-notice-bar" role="alert">
                    <span>{t('drawer.stageFailed', { reason: activeStage.summary })}</span>
                  </div>
                ) : null}
                {chatError ? (
                  <div className="tickets-notice-bar" role="alert">
                    <span>{chatError}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setChatError(null)}
                    >
                      {t('drawer.close')}
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {!activeStage?.sessionId ? (
              <div className="p-4">
                <div className="tickets-column-empty">{t('drawer.emptyStage')}</div>
              </div>
            ) : snapshot && renderSessionChat ? (
              <div className="ticket-drawer-chat-host react-conversation-body">
                {renderSessionChat(snapshot, setChatError)}
              </div>
            ) : (
              <div className="p-4">
                <div className="tickets-column-empty">{t('drawer.stageRunning')}</div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
