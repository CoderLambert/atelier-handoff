/**
 * @file 展示规划轮提交的正式方案并提供评审决定。
 * @implementation 展示旧版不可变提案，优先提供右栏预览；批准所见有效修订仍按旧语义单独启动受控实施。
 * @updated 2026-11-30T04:01:45+08:00
 */
import { useId, useRef } from 'react';
import { PanelRightOpen } from 'lucide-react';
import type { PlanDecision, PlanProposal } from '@shared/sessions/session-commands';
import { activeStatuses, type Run } from '@shared/types';
import { useUiTranslation } from '@/i18n';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { FieldError } from '@components/ui/field';
import { useDecidePlan } from '@/use-query/sessions/use-decide-plan';
import { commandError } from '../commands/errors';
import { Markdown } from '../markdown';
import type { OpenPlanPreview } from './preview-target';
import { AppTooltip } from '@components/ui/tooltip';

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
  onOpen,
}: {
  sessionId: string;
  runId: string;
  proposal: PlanProposal;
  status: Run['status'];
  current: boolean;
  actionable: boolean;
  readonlyProfile: boolean;
  busy: boolean;
  onOpen?: OpenPlanPreview;
}) {
  const { t } = useUiTranslation('chat');
  const id = useId();
  const lock = useRef(false);
  const { mutateAsync, isPending, variables, error } = useDecidePlan(sessionId);
  const { state } = proposal;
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
        <div className="flex items-center gap-2">
          <Badge
            variant={label === 'approved' ? 'success' : label === 'review' ? 'info' : 'secondary'}
          >
            {t(labels[label])}
          </Badge>
          {onOpen ? (
            <AppTooltip content={t('commands.openLegacyPreview')} side="top">
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                aria-label={t('commands.openLegacyPreview')}

                onClick={(event) =>
                  onOpen({ sessionId, runId, revision: proposal.revision }, event.currentTarget)
                }
              >
                <PanelRightOpen aria-hidden="true" />
              </Button>
            </AppTooltip>
          ) : null}
        </div>
      </header>
      {!onOpen ? (
        <div
          className="session-proposal-preview"
          role="region"
          tabIndex={0}
          aria-label={t('commands.proposalText')}
        >
          <Markdown text={proposal.text} />
        </div>
      ) : null}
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
