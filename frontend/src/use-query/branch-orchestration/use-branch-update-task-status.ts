/**
 * @file 更新并行分支任务状态。
 * @implementation 调用 PATCH 状态接口并回写波次详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  branchWaveDetailSchema,
  updateTaskStatusRequestSchema,
  type BranchTaskStatus,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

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
