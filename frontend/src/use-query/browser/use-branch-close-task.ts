/**
 * @file 关闭并行波次内的单个分支任务。
 * @implementation 调用 close 接口并回写最新波次详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { closeBranchTaskResponseSchema } from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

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
