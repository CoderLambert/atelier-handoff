/**
 * @file 展示规划轮提交的正式方案并提供评审决定。
 * @implementation 预览不可变正文并提交所见版本；实施始终使用受控修改。旧版本与只读智能体不能批准。
 * @updated 2026-11-29T16:34:00+08:00
 */
import { useId, useRef, useState } from 'react';
import type { PlanDecision, PlanProposal } from '@shared/session-commands';
import { activeStatuses, type Run } from '@shared/types';
import { useUiTranslation } from '@/i18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { useDecidePlan } from '@/use-query/sessions/use-decide-plan';
import { commandError } from './session-command-errors';
import { Markdown } from './markdown';

const labels = {
  review: 'commands.planReview',
  approved: 'commands.planApproved',
  cancelled: 'commands.planCancelled',
  stale: 'commands.planOutdated',
  preparing: 'commands.planPreparing',
} as const;

export function PlanProposalReview({
  sessionId,
  runId,
  proposal,
  status,
  current,
  actionable,
  readonlyProfile,
  busy,
}: {
  sessionId: string;
  runId: string;
  proposal: PlanProposal;
  status: Run['status'];
  current: boolean;
  actionable: boolean;
  readonlyProfile: boolean;
  busy: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const id = useId();
  const lock = useRef(false);
  const [confirmed, setConfirmed] = useState<'approved' | 'cancelled'>();
  const { mutateAsync, isPending, variables, error } = useDecidePlan(sessionId);
  const state = confirmed ?? proposal.state;
  const completed = status === 'completed';
  const label =
    state !== 'review'
      ? state
      : activeStatuses.includes(status)
        ? 'preparing'
        : completed && current
          ? 'review'
          : 'stale';
  const showActions = state === 'review' && completed && actionable;

  async function decide(action: PlanDecision['action']) {
    if (
      lock.current ||
      !showActions ||
      (action === 'approve' && (!current || readonlyProfile || busy))
    )
      return;
    lock.current = true;
    try {
      await mutateAsync({ runId, decision: { action, revision: proposal.revision } });
      setConfirmed(action === 'approve' ? 'approved' : 'cancelled');
    } catch {
      // Keep the visible proposal and let the mutation report the failure with a fresh snapshot.
    } finally {
      lock.current = false;
    }
  }

  return (
    <section className="session-proposal" aria-labelledby={`${id}-title`}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-title`}>{t('commands.proposalTitle')}</h3>
        <Badge
          variant={label === 'approved' ? 'success' : label === 'review' ? 'info' : 'secondary'}
        >
          {t(labels[label])}
        </Badge>
      </header>
      <div
        className="session-proposal-preview"
        role="region"
        tabIndex={0}
        aria-label={t('commands.proposalText')}
      >
        <Markdown text={proposal.text} />
      </div>
      {showActions ? (
        <footer className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            {t(
              !current
                ? 'commands.planStale'
                : readonlyProfile
                  ? 'commands.planReadonly'
                  : 'commands.approveHelp',
            )}
          </p>
          {current ? (
            <p className="text-xs text-muted-foreground">{t('commands.reviseHelp')}</p>
          ) : null}
          {busy && current && !readonlyProfile ? (
            <p className="text-sm text-muted-foreground">{t('commands.planBlocked')}</p>
          ) : null}
          {error ? (
            <FieldError>{commandError(error, t('commands.decisionFailed'), t)}</FieldError>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() => void decide('cancel')}
            >
              {t(
                isPending && variables?.decision.action === 'cancel'
                  ? 'commands.planCancelling'
                  : 'commands.cancelPlan',
              )}
            </Button>
            {current && !readonlyProfile ? (
              <Button
                type="button"
                size="sm"
                disabled={busy || isPending}
                onClick={() => void decide('approve')}
              >
                {t(
                  isPending && variables?.decision.action === 'approve'
                    ? 'commands.planApproving'
                    : 'commands.approvePlan',
                )}
              </Button>
            ) : null}
          </div>
        </footer>
      ) : null}
    </section>
  );
}
