/**
 * @file 执行并行分支波次的正式合并。
 * @implementation 调用 merge 接口并在成功后更新波次列表与详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  mergeWaveRequestSchema,
  mergeWaveResponseSchema,
  type MergeWaveRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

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
