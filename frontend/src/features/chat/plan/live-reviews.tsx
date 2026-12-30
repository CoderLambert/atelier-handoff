/**
 * @file 在对话轮展示当前方案评审与历史修订入口。
 * @implementation 按服务端状态和权限区分可操作评审与单行历史；决定绑定运行和修订，反馈失败后保留输入。
 * @updated 2026-11-30T10:25:47+08:00
 */
import { useId, useRef, useState } from 'react';
import { PanelRightOpen } from 'lucide-react';
import {
  planFeedbackLimit,
  type LivePlan,
  type LivePlanDecision,
  type LivePlanRevisionSummary,
} from '@shared/sessions/session-commands';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Field, FieldError, FieldLabel } from '@components/ui/field';
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import { useDecidePlan } from '@/use-query/sessions/use-decide-plan';
import type { OpenPlanPreview } from './preview-target';
import { commandError } from '../commands/errors';
import { AppTooltip } from '@components/ui/tooltip';

const stateLabels = {
  review: 'commands.planReview',
  approving: 'commands.planApproving',
  approved: 'commands.planApproved',
  revised: 'commands.planRevised',
  dismissed: 'commands.planDismissed',
  expired: 'commands.planExpired',
  interrupted: 'commands.planInterrupted',
} as const;

function RevisionDecision({
  sessionId,
  runId,
  revision,
  canApprove,
}: {
  sessionId: string;
  runId: string;
  revision: string;
  canApprove: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const id = useId();
  const [feedback, setFeedback] = useState('');
  const tooLong = feedback.length > planFeedbackLimit;
  const lock = useRef(false);
  const { mutateAsync, isPending, variables, error } = useDecidePlan(sessionId);

  async function decide(action: LivePlanDecision['action']) {
    if (
      lock.current ||
      isPending ||
      (action === 'approve' && !canApprove) ||
      (action === 'revise' && tooLong)
    )
      return;
    lock.current = true;
    try {
      const note = feedback.trim();
      await mutateAsync({
        runId,
        decision: { action, revision, ...(action === 'revise' && note ? { feedback: note } : {}) },
      });
    } catch {
      // Keep the textarea and let snapshot refresh resolve a conflicting decision.
    } finally {
      lock.current = false;
    }
  }

  return (
    <footer className="flex flex-col gap-2 border-t border-border pt-3">
      <p className="text-xs text-muted-foreground">
        {t(canApprove ? 'commands.approveContinueHelp' : 'commands.planReadonly')}
      </p>
      <Field data-invalid={tooLong || undefined}>
        <FieldLabel htmlFor={id}>{t('commands.feedbackLabel')}</FieldLabel>
        <Textarea
          id={id}
          value={feedback}
          disabled={isPending}
          aria-invalid={tooLong || undefined}
          aria-describedby={tooLong ? `${id}-limit` : undefined}
          placeholder={t('commands.feedbackPlaceholder')}
          onChange={(event) => setFeedback(event.target.value)}
          rows={2}
        />
        {tooLong ? (
          <FieldError id={`${id}-limit`}>
            {t('commands.feedbackTooLong', { count: planFeedbackLimit })}
          </FieldError>
        ) : null}
      </Field>
      {error ? (
        <FieldError role="alert">{commandError(error, t('commands.decisionFailed'), t)}</FieldError>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isPending}
          onClick={() => void decide('dismiss')}
        >
          {t(
            isPending && variables?.decision.action === 'dismiss'
              ? 'commands.dismissing'
              : 'commands.dismissReview',
          )}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isPending || tooLong}
          onClick={() => void decide('revise')}
        >
          {t(
            isPending && variables?.decision.action === 'revise'
              ? 'commands.revising'
              : 'commands.continuePlanning',
          )}
        </Button>
        {canApprove ? (
          <Button
            type="button"
            size="sm"
            disabled={isPending}
            onClick={() => void decide('approve')}
          >
            {t(
              isPending && variables?.decision.action === 'approve'
                ? 'commands.planApproving'
                : 'commands.approveContinue',
            )}
          </Button>
        ) : null}
      </div>
    </footer>
  );
}

function RevisionCard({
  item,
  number,
  sessionId,
  runId,
  actionable,
  canApprove,
  onOpen,
}: {
  item: LivePlanRevisionSummary;
  number: number;
  sessionId: string;
  runId: string;
  actionable: boolean;
  canApprove: boolean;
  onOpen?: OpenPlanPreview;
}) {
  const { t } = useUiTranslation('chat');
  const id = useId();
  const { revision, state, title } = item;
  const status = (
    <Badge
      variant={
        state === 'approved'
          ? 'success'
          : state === 'review' || state === 'approving'
            ? 'info'
            : 'secondary'
      }
    >
      {t(stateLabels[state])}
    </Badge>
  );
  const preview = onOpen ? (
    <AppTooltip content={t('commands.previewTitle')} side="top">
      <Button
        type="button"
        size="icon-sm"
        variant={actionable ? 'outline' : 'ghost'}
        aria-label={t('commands.openRevision', { number, title })}

        onClick={(event) => onOpen({ sessionId, runId, revision }, event.currentTarget)}
      >
        <PanelRightOpen aria-hidden="true" />
      </Button>
    </AppTooltip>
  ) : null;
  if (!actionable) {
    return (
      <div className="flex min-h-7 items-center gap-2 px-2 text-xs" data-plan-history>
        <span className="shrink-0 text-muted-foreground">
          {t('commands.revisionNumber', { number })}
        </span>
        <AppTooltip content={title} side="top">
          <span className="min-w-0 flex-1 truncate">{title}</span>
        </AppTooltip>
        {status}
        {preview}
      </div>
    );
  }
  return (
    <section className="session-proposal" aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-xs text-muted-foreground">
            {t('commands.revisionNumber', { number })}
          </span>
          <h3 id={id} className="break-words">
            {title}
          </h3>
        </div>
        <div className="flex items-center gap-2">
          {status}
          {preview}
        </div>
      </div>
      <RevisionDecision
        sessionId={sessionId}
        runId={runId}
        revision={revision}
        canApprove={canApprove}
      />
    </section>
  );
}

export function LivePlanReviews({
  plan,
  sessionId,
  runId,
  actionable,
  canApprove,
  onOpen,
}: {
  plan: LivePlan;
  sessionId: string;
  runId: string;
  actionable: boolean;
  canApprove: boolean;
  onOpen?: OpenPlanPreview;
}) {
  return plan.revisions.map((item, index) => (
    <RevisionCard
      key={item.revision}
      item={item}
      number={index + 1}
      sessionId={sessionId}
      runId={runId}
      actionable={
        actionable &&
        plan.phase === 'planning' &&
        index === plan.revisions.length - 1 &&
        item.state === 'review'
      }
      canApprove={canApprove}
      onOpen={onOpen}
    />
  ));
}
