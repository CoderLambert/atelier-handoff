/**
 * @file 执行并行分支编排波次的 Git Preflight 校验。
 * @implementation 调用 preflight 接口检查分支边界、基线状态及各任务远端分支提交数，并在成功后刷新波次详情缓存。
 * @updated 2026-12-25T09:42:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { gitPreflightResultSchema } from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function usePreflightBranchWave(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (waveId: string) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/preflight?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          schema: gitPreflightResultSchema,
        },
      ),
    onSuccess: (_data, waveId) => {
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.detail(projectId, waveId) });
    },
  });
}
