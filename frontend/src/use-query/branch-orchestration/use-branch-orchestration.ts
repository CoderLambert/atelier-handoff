/**
 * @file 提供并行分支编排工作台的活跃波次摘要查询与各单操作 Hook 统一出口。
 * @implementation 本文件仅保留 useActiveBranchWaveSummary 单次 API 查询，其余操作按单文件单请求拆分至同目录 use-branch-*.ts 并统一重导出。
 * @updated 2027-01-02T12:30:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { activeBranchWaveSummaryResponseSchema } from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export { branchWaveKeys };
export { useBranchWaves } from './use-branch-waves';
export { useBranchWaveDetail } from './use-branch-wave-detail';
export { useCreateBranchWave } from './use-branch-create-wave';
export { useDeleteBranchWave } from './use-branch-delete-wave';
export { usePreflightBranchWave } from './use-branch-preflight-wave';
export { useSyncLocalParentBranch } from './use-branch-sync-local-parent';
export { useUpdateBranchTaskStatus } from './use-branch-update-task-status';
export { useLaunchWaveCloudTasks } from './use-branch-launch-cloud';
export { useVerifyBranchTask } from './use-branch-verify-task';
export { useStartVerifyBranchTask } from './use-start-branch-verify-task';
export { useDryRunMergeWave } from './use-branch-dry-run-merge';
export { useStartDryRunMergeWave } from './use-start-branch-dry-run-merge';
export { useMergeWave } from './use-branch-merge-wave';
export { useRollbackWaveMerge } from './use-branch-rollback-wave';
export { usePollWaveCloudTasks } from './use-branch-poll-cloud';
export { useSendCloudTaskFollowUp } from './use-branch-send-follow-up';
export { useResolveCloudTaskApproval } from './use-branch-resolve-approval';
export { useFeedbackTaskFailure } from './use-branch-feedback-failure';
export { usePlanDesignDocDiff } from './use-branch-plan-doc-diff';
export { useDispatchDesignDocDelta } from './use-branch-dispatch-doc-delta';
export { useCloseBranchTask } from './use-branch-close-task';
export { useReopenBranchTask } from './use-branch-reopen-task';
export { useCleanupMergedTasks } from './use-branch-cleanup-merged';

export function useActiveBranchWaveSummary(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: branchWaveKeys.activeSummary(projectId),
    meta: { refreshOnSseReconnect: true },
    enabled: Boolean(projectId) && enabled,
    queryFn: ({ signal }) =>
      api(`/api/branch-orchestration/active-summary?projectId=${encodeURIComponent(projectId)}`, {
        schema: activeBranchWaveSummaryResponseSchema,
        signal,
      }),
  });
}
export { useSyncCloudSession } from './use-branch-sync-cloud-session';
export { useBranchWaveTimeline } from './use-branch-wave-timeline';
export { useAddBranchWaveNote } from './use-add-branch-wave-note';
export { useOpenBranchCoordinatorSession } from './use-branch-coordinator-session';
export { useStartBranchParentSync } from './use-start-branch-parent-sync';
