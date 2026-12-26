/**
 * @file 查询项目并行分支编排波次列表。
 * @implementation 通过统一 api() 客户端按 projectId 读取波次列表并使用共享 Zod schema 校验。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { branchWaveListResponseSchema } from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useBranchWaves(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: branchWaveKeys.list(projectId),
    meta: { refreshOnSseReconnect: true },
    enabled: Boolean(projectId) && enabled,
    queryFn: () =>
      api(`/api/branch-orchestration/waves?projectId=${encodeURIComponent(projectId)}`, {
        schema: branchWaveListResponseSchema,
      }),
  });
}
