/**
 * @file 一键快进同步本地父分支至远端并刷新波次基线。
 * @implementation 调用 sync-local-parent 接口安全快进本地父分支并刷新波次详情与列表缓存。
 * @updated 2027-01-02T12:30:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { syncLocalParentBranchResponseSchema } from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useSyncLocalParentBranch(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (waveId: string) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/sync-local-parent?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          schema: syncLocalParentBranchResponseSchema,
        },
      ),
    onSuccess: (data, waveId) => {
      queryClient.setQueryData(branchWaveKeys.detail(projectId, waveId), data.detail);
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.list(projectId) });
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.detail(projectId, waveId) });
    },
  });
}
