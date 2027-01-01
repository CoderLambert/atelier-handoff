/**
 * @file 渲染一个会话轮次或其单独测量的时间线行。
 * @implementation 将运行状态和方案评审保留在对应运行尾部。
 * @updated 2027-01-01T13:35:00+08:00
 */
import { Fragment } from 'react';
import type { OpenPlanPreview } from '../plan/preview-target';
import { RunPlanReviews } from '../run/plan-reviews';
import { LegacyMessageTurn } from './legacy-message-turn';
import { OrderedRun, type OrderedRunWindow } from './ordered-run';
import { recoverable, type LegacyTurn, type OrderedTurn, type TurnState } from './turns';

export function ConversationTurn({
  turn,
  window,
  turnState,
  composerPlanRunId,
  stopPendingRunId,
  retryDisabled,
  latestRunId,
  agentRevisionId,
  desktopCommands,
  onOpenPlan,
  readonlyProfile,
  planBlocked,
}: {
  turn: LegacyTurn | OrderedTurn;
  window?: OrderedRunWindow;
  turnState: Omit<TurnState, 'isComposerPlanOwner' | 'stopPending' | 'retryDisabled'>;
  composerPlanRunId?: string;
  stopPendingRunId?: string;
  retryDisabled: boolean;
  latestRunId?: string;
  agentRevisionId?: string | null;
  desktopCommands?: boolean;
  onOpenPlan?: OpenPlanPreview;
  readonlyProfile: boolean;
  planBlocked?: boolean;
}) {
  const { run } = turn.slice;
  const ownsRunStatus =
    turn.kind === 'ordered' ? !window || window.kind === 'tail' : turn.isFooterOwner;
  const state: TurnState = {
    ...turnState,
    isComposerPlanOwner: ownsRunStatus && Boolean(run && run.id === composerPlanRunId),
    stopPending: ownsRunStatus && Boolean(run && run.id === stopPendingRunId),
    retryDisabled: retryDisabled && ownsRunStatus && Boolean(run && recoverable(run)),
  };
  const key = turn.kind === 'ordered' ? `ordered:${turn.slice.run.id}` : turn.message.id;
  return (
    <Fragment key={key}>
      {turn.kind === 'ordered' ? (
        <OrderedRun turn={turn} {...state} window={window} />
      ) : (
        <LegacyMessageTurn turn={turn} {...state} />
      )}
      {ownsRunStatus && run && (run.livePlan || run.proposal) ? (
        <RunPlanReviews
          run={run}
          latestRunId={latestRunId}
          agentRevisionId={agentRevisionId ?? undefined}
          actionable={Boolean(!turnState.archived && desktopCommands)}
          onOpen={onOpenPlan}
          readonlyProfile={readonlyProfile}
          busy={Boolean(planBlocked)}
        />
      ) : null}
    </Fragment>
  );
}
