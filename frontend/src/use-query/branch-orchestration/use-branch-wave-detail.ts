/**
 * @file 查询单个并行分支编排波次详情。
 * @implementation 按 projectId 与 waveId 读取完整波次与任务状态。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { branchWaveDetailSchema } from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useBranchWaveDetail(projectId: string, waveId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: branchWaveKeys.detail(projectId, waveId ?? ''),
    meta: { refreshOnSseReconnect: true },
    enabled: Boolean(projectId) && Boolean(waveId) && enabled,
    queryFn: () =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId ?? '')}?projectId=${encodeURIComponent(projectId)}`,
        { schema: branchWaveDetailSchema },
      ),
  });
}
