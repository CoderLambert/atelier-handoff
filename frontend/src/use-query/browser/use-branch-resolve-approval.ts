/**
 * @file 处理云端分支任务的审批决策。
 * @implementation 调用 approval 接口并回写最新波次详情。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  branchWaveDetailSchema,
  resolveCloudTaskApprovalRequestSchema,
  type ResolveCloudTaskApprovalRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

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
