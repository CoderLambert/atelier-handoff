/**
 * @file 重新打开已关闭的并行分支任务。
 * @implementation 调用 reopen 接口并回写最新波次详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { branchWaveDetailSchema } from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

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
