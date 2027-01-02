/**
 * @file 查询单个并行分支编排波次详情。
 * @implementation 按 projectId 与 waveId 读取完整波次与任务状态。复用详情选项刷新队列状态。
 * @updated 2027-01-02T13:19:51+08:00
 */
import { useQuery, useQueryClient, queryOptions } from '@tanstack/react-query';
import { branchWaveDetailSchema } from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useBranchWaveDetail(projectId: string, waveId: string | null, enabled: boolean) {
  return useQuery({
    ...detailOptions(projectId, waveId),
    enabled: Boolean(projectId && waveId && enabled),
  });
}

export function useRefreshWaveDetail(projectId: string) {
  const client = useQueryClient();
  return (waveId: string) =>
    client.fetchQuery({ ...detailOptions(projectId, waveId), staleTime: 0, retry: false });
}

function detailOptions(projectId: string, waveId: string | null) {
  return queryOptions({
    queryKey: branchWaveKeys.detail(projectId, waveId ?? ''),
    meta: { refreshOnSseReconnect: true },

    queryFn: () =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId ?? '')}?projectId=${encodeURIComponent(projectId)}`,
        { schema: branchWaveDetailSchema },
      ),
  });
}
