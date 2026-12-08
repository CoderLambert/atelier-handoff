/**
 * @file 渲染项目工单右侧详情抽屉与内嵌原子会话流。
 * @implementation 支持阶段标签切换、分支一键复制、实时消息与工具轨迹展示、内联权限审批、打回追加 Fix 与单工单草稿保活。
 * @updated 2026-12-07T08:02:00-06:00
 */
import { useEffect, useState } from 'react';
import { Copy, Play, X } from 'lucide-react';
import { permissionTierToExecutionFields } from '@shared/run/permission-tier';
import type { TicketDetail } from '@shared/tickets/types';
import { emptyDraft } from '@shared/types';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Textarea } from '@components/ui/textarea';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { useDecidePermission } from '@/use-query/permissions/use-decide-permission';
import { useSendSessionMessage } from '@/use-query/sessions/use-send-session-message';
import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';
import type { TicketActionName } from '@/use-query/tickets/use-ticket-action';
import { TicketDiffView } from './ticket-diff-view';

export interface TicketDrawerProps {
  ticket: TicketDetail | null;
  projectName: string;
  busy: boolean;
  initialFixOpen?: boolean;
  onClose: () => void;
  onAction: (id: string, action: TicketActionName, feedback?: string) => Promise<void>;
}

export function TicketDrawer({
  ticket,
  projectName,
  busy,
  initialFixOpen = false,
  onClose,
  onAction,
}: TicketDrawerProps) {
  const { t } = useUiTranslation('tickets');
  const [stageIdx, setStageIdx] = useState(0);
  const [drawerTab, setDrawerTab] = useState<'session' | 'diff'>('session');
  const [fixOpen, setFixOpen] = useState(initialFixOpen);
  const [fixFeedback, setFixFeedback] = useState('');
  const [copied, setCopied] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const decidePermission = useDecidePermission();
  const sendMessage = useSendSessionMessage();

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

  useEffect(() => {
    if (!ticket) return;
    setDrawerTab('session');
    setFixOpen(initialFixOpen);
    setFixFeedback('');
  }, [initialFixOpen, ticket?.id]);

  useEffect(() => {
    if (!ticket) return;
    setStageIdx(activeStageIndex >= 0 ? activeStageIndex : Math.max(0, ticket.stages.length - 1));
  }, [ticket?.id, activeStageId, activeStageIndex, ticket?.stages.length]);

  const activeStage = ticket ? (ticket.stages[stageIdx] ?? ticket.stages[0]) : undefined;
  const sessionQuery = useSessionSnapshot(activeStage?.sessionId ?? undefined);
  const snapshot = sessionQuery.data;

  if (!ticket) return null;

  const pendingPermissions = (snapshot?.permissions ?? []).filter((p) => p.status === 'pending');
  const draftText = drafts[ticket.id] ?? '';

  const copyBranch = () => {
    void navigator.clipboard?.writeText(ticket.branch).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const handleSendFollowup = async () => {
    const text = draftText.trim();
    if (!text || !activeStage?.sessionId) return;
    const fields = permissionTierToExecutionFields(activeStage.permissionTier);
    await sendMessage.mutateAsync({
      sessionId: activeStage.sessionId,
      body: {
        ...emptyDraft(),
        text,
        idempotencyKey: crypto.randomUUID(),
        mode: fields.mode,
        executionPreference: fields.executionPreference,
        ...(fields.approvalMode ? { approvalMode: fields.approvalMode } : {}),
      },
    });
    setDrafts((prev) => ({ ...prev, [ticket.id]: '' }));
  };

  return (
    <div
      className="ticket-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={ticket.title}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="ticket-drawer-panel">
        <header className="ticket-drawer-header">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="ticket-card-code">{ticket.code}</span>
                <span className="ticket-tag">{projectName}</span>
                <button
                  type="button"
                  className="ticket-tag is-mono cursor-pointer border border-transparent hover:border-[var(--ui-primary)]"
                  title={t('drawer.copyBranch')}
                  onClick={copyBranch}
                >
                  <span>{`${ticket.baseBranch} → ${ticket.branch}`}</span>
                  <Copy size={12} aria-hidden="true" />
                  {copied ? <span>{t('drawer.copied')}</span> : null}
                </button>
              </div>
              <h2 className="mt-1 text-base font-semibold">{ticket.title}</h2>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('drawer.close')}
              onClick={onClose}
            >
              <X size={16} aria-hidden="true" />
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
                    onClick={() => setFixOpen((prev) => !prev)}
                  >
                    {t('action.fix')}
                  </Button>
                </>
              ) : null}
              {ticket.status === 'done' && ticket.useWorktree && !ticket.worktreeCleaned ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void onAction(ticket.id, 'cleanup-worktree')}
                >
                  {t('action.cleanupWorktree')}
                </Button>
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
            <div className="flex items-center gap-2 pt-2">
              <Input
                value={fixFeedback}
                placeholder={t('drawer.fixPlaceholder')}
                onChange={(event) => setFixFeedback(event.target.value)}
              />
              <Button
                type="button"
                size="sm"
                disabled={busy || !fixFeedback.trim()}
                onClick={async () => {
                  await onAction(ticket.id, 'fix', fixFeedback.trim());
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

        <div className="ticket-drawer-body">
          {drawerTab === 'diff' ? (
            ticket.useWorktree && (!ticket.worktreeId || ticket.worktreeCleaned) ? (
              <div className="tickets-column-empty">{t('drawer.diffNoWorktree')}</div>
            ) : (
              <TicketDiffView
                projectId={ticket.projectId}
                treeId={ticket.worktreeId ?? ticket.projectId}
              />
            )
          ) : (
            <>
              {ticket.description ? (
                <div className="ticket-drawer-card">
                  <div className="mb-1 text-xs font-semibold text-[var(--ui-muted-foreground)]">
                    {t('drawer.description')}
                  </div>
                  <div className="whitespace-pre-wrap">{ticket.description}</div>
                </div>
              ) : null}

              {activeStage?.status === 'running' ? (
                <div className="ticket-drawer-card" role="status">
                  {t('drawer.stageRunning')}
                </div>
              ) : null}
              {activeStage?.status === 'failed' && activeStage.summary ? (
                <div className="tickets-notice-bar" role="alert">
                  <span>{t('drawer.stageFailed', { reason: activeStage.summary })}</span>
                </div>
              ) : null}
              {!activeStage?.sessionId ? (
                <div className="tickets-column-empty">{t('drawer.emptyStage')}</div>
              ) : (
                <>
                  {(snapshot?.tools.length ?? 0) > 0 ? (
                    <div className="ticket-tools-box">
                      <div className="mb-1.5 text-xs font-semibold text-[var(--ui-muted-foreground)]">
                        {t('drawer.toolsHeading', { count: snapshot?.tools.length ?? 0 })}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(snapshot?.tools ?? []).slice(-12).map((tool) => (
                          <span
                            key={tool.id}
                            className={cn(
                              'ticket-tag is-mono',
                              tool.status === 'failed' || tool.status === 'denied'
                                ? 'is-warning'
                                : tool.status === 'succeeded'
                                  ? 'is-worktree'
                                  : '',
                            )}
                            title={tool.inputSummary}
                          >
                            {`${tool.name} · ${tool.status}`}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {(snapshot?.messages ?? []).map((msg) => (
                    <div
                      key={msg.id}
                      className={cn(
                        'ticket-drawer-msg',
                        msg.role === 'user' ? 'is-user' : 'is-assistant',
                      )}
                    >
                      {msg.text}
                    </div>
                  ))}
                  {pendingPermissions.map((perm) => (
                    <div key={perm.id} className="ticket-drawer-approval">
                      <div className="text-xs font-semibold text-[var(--ui-warning)]">
                        {`${t('drawer.approvalTitle')} · ${perm.kind}`}
                      </div>
                      <div className="text-sm">{perm.reason || perm.command || perm.path}</div>
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={decidePermission.isPending}
                          onClick={() =>
                            void decidePermission.mutateAsync({
                              id: perm.id,
                              version: perm.version,
                              sessionId: perm.sessionId,
                              runId: perm.runId,
                              decision: 'deny',
                            })
                          }
                        >
                          {t('drawer.deny')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={decidePermission.isPending}
                          onClick={() =>
                            void decidePermission.mutateAsync({
                              id: perm.id,
                              version: perm.version,
                              sessionId: perm.sessionId,
                              runId: perm.runId,
                              decision: 'allow',
                            })
                          }
                        >
                          {t('drawer.allow')}
                        </Button>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </div>

        {drawerTab === 'session' && activeStage?.sessionId ? (
          <div className="ticket-drawer-composer">
            <Textarea
              rows={2}
              value={draftText}
              placeholder={t('drawer.composerPlaceholder')}
              onChange={(event) =>
                setDrafts((prev) => ({ ...prev, [ticket.id]: event.target.value }))
              }
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void handleSendFollowup();
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              disabled={sendMessage.isPending || !draftText.trim()}
              onClick={() => void handleSendFollowup()}
            >
              {t('drawer.send')}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
