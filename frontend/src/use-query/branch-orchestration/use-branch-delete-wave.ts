/**
 * @file 删除并行分支编排波次。
 * @implementation 调用 DELETE 波次接口并清理对应详情与列表缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

const deleteWaveResponseSchema = z.strictObject({ deleted: z.boolean() });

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
