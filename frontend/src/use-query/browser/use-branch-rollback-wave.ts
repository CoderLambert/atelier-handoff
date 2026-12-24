/**
 * @file 回滚并行分支波次的合并提交。
 * @implementation 调用 rollback 接口并刷新波次列表与详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  rollbackWaveMergeRequestSchema,
  rollbackWaveMergeResponseSchema,
  type RollbackWaveMergeRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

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
