/**
 * @file 为所属运行尾部呈现规划修订历史或旧版提案。
 * @implementation 同轮评审依赖 Run 状态；旧提案独立保留批准另起运行的语义。
 * @updated 2026-11-30T03:36:00+08:00
 */
import type { Run } from '@shared/types';
import { isActive } from './conversation-turns';
import { LivePlanReviews } from './live-plan-reviews';
import type { OpenPlanPreview } from './plan-preview-target';
import { PlanProposalReview } from './plan-proposal-review';
import { isCurrentProposal } from './session-command-model';

export function RunPlanReviews({
  run,
  latestRunId,
  agentRevisionId,
  actionable,
  readonlyProfile,
  busy,
  onOpen,
}: {
  run: Run;
  latestRunId?: string;
  agentRevisionId?: string;
  actionable: boolean;
  readonlyProfile: boolean;
  busy: boolean;
  onOpen?: OpenPlanPreview;
}) {
  return (
    <>
      {run.livePlan ? (
        <LivePlanReviews
          plan={run.livePlan}
          sessionId={run.sessionId}
          runId={run.id}
          actionable={isActive(run) && actionable}
          canApprove={!readonlyProfile}
          onOpen={onOpen}
        />
      ) : null}
      {run.proposal ? (
        <PlanProposalReview
          key={run.proposal.revision}
          sessionId={run.sessionId}
          runId={run.id}
          proposal={run.proposal}
          status={run.status}
          current={isCurrentProposal(run, latestRunId, agentRevisionId)}
          actionable={actionable}
          onOpen={onOpen}
          readonlyProfile={readonlyProfile}
          busy={busy}
        />
      ) : null}
    </>
  );
}
