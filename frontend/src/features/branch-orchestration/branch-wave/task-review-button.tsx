/**
 * @file 提供分支任务的人工验收与 Gemini 提交核对操作。
 * @implementation 待核对的提交需要在原会话确认，其他人工验收沿用分支验证状态操作。
 * @updated 2027-01-01T22:00:00+08:00
 */
import { CheckCircle2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import type { BranchTaskCard } from '@shared/branch-orchestration';
import type { BranchWaveActions } from './use-branch-wave-actions';
import type { BranchWaveState } from './use-branch-wave-state';

export function TaskReviewButton({
  task,
  waveId,
  waveState,
  actions,
}: {
  task: BranchTaskCard;
  waveId: string;
  waveState: BranchWaveState;
  actions: BranchWaveActions;
}) {
  const {
    t,
    updateTaskStatus,
    setLocalError,
    resolveApproval,
    setActionNotice,
    isGitActionPending,
  } = waveState;
  const { handleReleaseAndResume } = actions;
  const needsSubmissionCheck = Boolean(task.cloudBinding?.submissionUnconfirmed);

  return (
    <Button
      type="button"
      size="xs"
      variant="secondary"
      disabled={
        needsSubmissionCheck
          ? resolveApproval.isPending || Boolean(task.pendingApproval)
          : updateTaskStatus.isPending || isGitActionPending
      }
      onClick={() => {
        if (needsSubmissionCheck) {
          void handleReleaseAndResume(waveId, task.id);
          return;
        }
        setLocalError(null);
        setActionNotice(null);
        void updateTaskStatus
          .mutateAsync({ waveId, taskId: task.id, status: 'verified' })
          .catch((error: unknown) =>
            setLocalError(error instanceof Error ? error.message : String(error), waveId),
          );
      }}
    >
      <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden="true" />
      {t(
        needsSubmissionCheck
          ? 'branchWaves.geminiSubmissionReviewed'
          : 'branchWaves.approveHumanReview',
      )}
    </Button>
  );
}
