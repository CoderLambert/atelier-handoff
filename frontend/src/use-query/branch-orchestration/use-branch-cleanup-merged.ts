/**
 * @file 清理并行波次内已合并任务的本地/远端残留分支。
 * @implementation 调用 cleanup-merged 接口并更新波次详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cleanupMergedTasksResponseSchema } from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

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
