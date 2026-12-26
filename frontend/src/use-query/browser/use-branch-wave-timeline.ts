/**
 * @file 查询并行分支波次全生命周期时间线事件流。
 * @implementation 按项目、波次、任务与事件分类分页拉取 SQLite 时间线事件，受 branch_orchestration.updated SSE 自动失效刷新。
 * @updated 2026-12-26T15:40:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import {
  listWaveTimelineResponseSchema,
  type WaveTimelineCategory,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export interface UseBranchWaveTimelineOptions {
  readonly taskId?: string;
  readonly category?: WaveTimelineCategory;
  readonly beforeId?: number;
  readonly limit?: number;
  readonly enabled?: boolean;
}

export function useBranchWaveTimeline(
  projectId: string,
  waveId: string | null | undefined,
  options: UseBranchWaveTimelineOptions = {},
) {
  const { taskId, category, beforeId, limit = 50, enabled = true } = options;
  return useQuery({
    queryKey: branchWaveKeys.timeline(projectId, waveId ?? '', {
      taskId,
      category,
      beforeId,
      limit,
    }),
    meta: { refreshOnSseReconnect: true },
    enabled: Boolean(projectId) && Boolean(waveId) && enabled,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ projectId });
      if (taskId) params.set('taskId', taskId);
      if (category) params.set('category', category);
      if (beforeId) params.set('beforeId', String(beforeId));
      if (limit) params.set('limit', String(limit));
      return api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId ?? '')}/timeline?${params.toString()}`,
        {
          schema: listWaveTimelineResponseSchema,
          signal,
        },
      );
    },
  });
}
