/**
 * @file 创建新的并行分支编排波次。
 * @implementation 校验创建请求载荷并刷新项目波次列表与详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  branchWaveDetailSchema,
  createWaveRequestSchema,
  type CreateWaveRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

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
