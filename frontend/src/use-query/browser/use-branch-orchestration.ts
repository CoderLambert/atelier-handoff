/**
 * @file 提供并行分支编排工作台的 React Query 数据查询与变更 Hook。
 * @implementation 复用统一 api() 客户端与共享 Zod schema，支持波次列表、波次详情、创建/删除、Git Preflight 校验、任务状态切换与云端批量发射。
 * @updated 2026-12-23T06:37:00-08:00
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  activeBranchWaveSummaryResponseSchema,
  branchWaveDetailSchema,
  branchWaveListResponseSchema,
  cleanupMergedTasksResponseSchema,
  closeBranchTaskResponseSchema,
  createWaveRequestSchema,
  dispatchDesignDocDeltaRequestSchema,
  dispatchDesignDocDeltaResponseSchema,
  dryRunMergeWaveRequestSchema,
  dryRunMergeWaveResponseSchema,
  feedbackTaskFailureRequestSchema,
  gitPreflightResultSchema,
  launchWaveCloudTasksRequestSchema,
  launchWaveCloudTasksResponseSchema,
  mergeWaveRequestSchema,
  mergeWaveResponseSchema,
  planDesignDocDiffRequestSchema,
  planDesignDocDiffResponseSchema,
  pollWaveCloudSessionsRequestSchema,
  pollWaveCloudSessionsResponseSchema,
  resolveCloudTaskApprovalRequestSchema,
  rollbackWaveMergeRequestSchema,
  rollbackWaveMergeResponseSchema,
  sendCloudTaskFollowUpRequestSchema,
  sendCloudTaskFollowUpResponseSchema,
  updateTaskStatusRequestSchema,
  verifyBranchTaskRequestSchema,
  verifyBranchTaskResponseSchema,
  type BranchTaskStatus,
  type CreateWaveRequest,
  type DispatchDesignDocDeltaRequest,
  type DryRunMergeWaveRequest,
  type FeedbackTaskFailureRequest,
  type LaunchWaveCloudTasksRequest,
  type MergeWaveRequest,
  type PlanDesignDocDiffRequest,
  type PollWaveCloudSessionsRequest,
  type ResolveCloudTaskApprovalRequest,
  type RollbackWaveMergeRequest,
  type SendCloudTaskFollowUpRequest,
  type VerifyBranchTaskRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';

export const branchWaveKeys = {
  all: ['branch-orchestration'] as const,
  list: (projectId: string) => ['branch-orchestration', 'waves', projectId] as const,
  activeSummary: (projectId: string) =>
    ['branch-orchestration', 'active-summary', projectId] as const,
  detail: (projectId: string, waveId: string) =>
    ['branch-orchestration', 'wave', projectId, waveId] as const,
};

const deleteWaveResponseSchema = z.strictObject({ deleted: z.boolean() });

export function useBranchWaves(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: branchWaveKeys.list(projectId),
    enabled: Boolean(projectId) && enabled,
    queryFn: () =>
      api(`/api/branch-orchestration/waves?projectId=${encodeURIComponent(projectId)}`, {
        schema: branchWaveListResponseSchema,
      }),
  });
}

export function useActiveBranchWaveSummary(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: branchWaveKeys.activeSummary(projectId),
    enabled: Boolean(projectId) && enabled,
    queryFn: ({ signal }) =>
      api(`/api/branch-orchestration/active-summary?projectId=${encodeURIComponent(projectId)}`, {
        schema: activeBranchWaveSummaryResponseSchema,
        signal,
      }),
  });
}

export function useBranchWaveDetail(projectId: string, waveId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: branchWaveKeys.detail(projectId, waveId ?? ''),
    enabled: Boolean(projectId) && Boolean(waveId) && enabled,
    queryFn: () =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId ?? '')}?projectId=${encodeURIComponent(projectId)}`,
        { schema: branchWaveDetailSchema },
      ),
  });
}

export function useCreateBranchWave(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateWaveRequest) =>
      api('/api/branch-orchestration/waves', {
        method: 'POST',
        body: createWaveRequestSchema.parse(payload),
        schema: branchWaveDetailSchema,
      }),
    onSuccess: (detail) => {
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.list(projectId) });
      queryClient.setQueryData(branchWaveKeys.detail(projectId, detail.wave.id), detail);
    },
  });
}

export function useDeleteBranchWave(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (waveId: string) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'DELETE',
          schema: deleteWaveResponseSchema,
        },
      ),
    onSuccess: (_res, waveId) => {
      queryClient.removeQueries({ queryKey: branchWaveKeys.detail(projectId, waveId) });
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.list(projectId) });
    },
  });
}

export function usePreflightBranchWave(projectId: string) {
  return useMutation({
    mutationFn: (waveId: string) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/preflight?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          schema: gitPreflightResultSchema,
        },
      ),
  });
}

export function useUpdateBranchTaskStatus(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      taskId,
      status,
    }: {
      waveId: string;
      taskId: string;
      status: BranchTaskStatus;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/status?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'PATCH',
          body: updateTaskStatusRequestSchema.parse({ status }),
          schema: branchWaveDetailSchema,
        },
      ),
    onSuccess: (detail) => {
      queryClient.setQueryData(branchWaveKeys.detail(projectId, detail.wave.id), detail);
    },
  });
}

export function useLaunchWaveCloudTasks(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ waveId, payload }: { waveId: string; payload: LaunchWaveCloudTasksRequest }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/launch-cloud?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: launchWaveCloudTasksRequestSchema.parse(payload),
          schema: launchWaveCloudTasksResponseSchema,
        },
      ),
    onSuccess: (response) => {
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.list(projectId) });
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}

export function useVerifyBranchTask(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      taskId,
      payload = {},
    }: {
      waveId: string;
      taskId: string;
      payload?: VerifyBranchTaskRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/verify?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: verifyBranchTaskRequestSchema.parse(payload),
          schema: verifyBranchTaskResponseSchema,
        },
      ),
    onSuccess: (response) => {
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}

export function useDryRunMergeWave(projectId: string) {
  return useMutation({
    mutationFn: ({ waveId, payload = {} }: { waveId: string; payload?: DryRunMergeWaveRequest }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/dry-run-merge?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: dryRunMergeWaveRequestSchema.parse(payload),
          schema: dryRunMergeWaveResponseSchema,
        },
      ),
  });
}

export function useMergeWave(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ waveId, payload = {} }: { waveId: string; payload?: MergeWaveRequest }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/merge?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: mergeWaveRequestSchema.parse(payload),
          schema: mergeWaveResponseSchema,
        },
      ),
    onSuccess: (response) => {
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.list(projectId) });
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}

export function useRollbackWaveMerge(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      payload = { strategy: 'revert' },
    }: {
      waveId: string;
      payload?: RollbackWaveMergeRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/rollback?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: rollbackWaveMergeRequestSchema.parse(payload),
          schema: rollbackWaveMergeResponseSchema,
        },
      ),
    onSuccess: (response) => {
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.list(projectId) });
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}

export function usePollWaveCloudTasks(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      payload = {},
    }: {
      waveId: string;
      payload?: PollWaveCloudSessionsRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/poll-cloud?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: pollWaveCloudSessionsRequestSchema.parse(payload),
          schema: pollWaveCloudSessionsResponseSchema,
        },
      ),
    onSuccess: (response) => {
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}

export function useSendCloudTaskFollowUp(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      taskId,
      payload,
    }: {
      waveId: string;
      taskId: string;
      payload: SendCloudTaskFollowUpRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/follow-up?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: sendCloudTaskFollowUpRequestSchema.parse(payload),
          schema: sendCloudTaskFollowUpResponseSchema,
        },
      ),
    onSuccess: (response) => {
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}

export function useResolveCloudTaskApproval(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      taskId,
      payload,
    }: {
      waveId: string;
      taskId: string;
      payload: ResolveCloudTaskApprovalRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/approval?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: resolveCloudTaskApprovalRequestSchema.parse(payload),
          schema: branchWaveDetailSchema,
        },
      ),
    onSuccess: (detail) => {
      queryClient.setQueryData(branchWaveKeys.detail(projectId, detail.wave.id), detail);
    },
  });
}

export function useFeedbackTaskFailure(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      taskId,
      payload = {},
    }: {
      waveId: string;
      taskId: string;
      payload?: FeedbackTaskFailureRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/feedback-failure?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: feedbackTaskFailureRequestSchema.parse(payload),
          schema: sendCloudTaskFollowUpResponseSchema,
        },
      ),
    onSuccess: (response) => {
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}

export function usePlanDesignDocDiff(projectId: string) {
  return useMutation({
    mutationFn: ({
      waveId,
      payload = {},
    }: {
      waveId: string;
      payload?: PlanDesignDocDiffRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/design-doc-diff?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: planDesignDocDiffRequestSchema.parse(payload),
          schema: planDesignDocDiffResponseSchema,
        },
      ),
  });
}

export function useDispatchDesignDocDelta(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ waveId, payload }: { waveId: string; payload: DispatchDesignDocDeltaRequest }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/dispatch-doc-delta?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: dispatchDesignDocDeltaRequestSchema.parse(payload),
          schema: dispatchDesignDocDeltaResponseSchema,
        },
      ),
    onSuccess: (response) => {
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}

export function useCloseBranchTask(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ waveId, taskId }: { waveId: string; taskId: string }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/close?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          schema: closeBranchTaskResponseSchema,
        },
      ),
    onSuccess: (response) => {
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}

export function useReopenBranchTask(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ waveId, taskId }: { waveId: string; taskId: string }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/reopen?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          schema: branchWaveDetailSchema,
        },
      ),
    onSuccess: (detail) => {
      queryClient.setQueryData(branchWaveKeys.detail(projectId, detail.wave.id), detail);
    },
  });
}

export function useCleanupMergedTasks(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (waveId: string) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/cleanup-merged?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          schema: cleanupMergedTasksResponseSchema,
        },
      ),
    onSuccess: (response) => {
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}
