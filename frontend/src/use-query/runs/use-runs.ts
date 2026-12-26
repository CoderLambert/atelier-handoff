/**
 * @file 查询运行分页列表。
 * @implementation 按项目、会话、状态和分页条件构造可取消查询。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { runsPageSchema } from '@/api/schemas';
import { runKeys, type RunListFilters } from './keys';

export const runsQuery = (filters: RunListFilters | undefined) =>
  queryOptions({
    queryKey: runKeys.list(filters),
    meta: { refreshOnSseReconnect: true },
    queryFn: !filters
      ? skipToken
      : ({ signal }) => {
          const query = new URLSearchParams({
            limit: String(filters.limit),
            offset: String(filters.offset),
          });
          if (filters.projectId) query.set('projectId', filters.projectId);
          if (filters.sessionId) query.set('sessionId', filters.sessionId);
          if (filters.status) query.set('status', filters.status);
          return api(`/api/runs?${query}`, { signal, schema: runsPageSchema });
        },
    retry: false,
    staleTime: 0,
  });

export function useRuns(filters: RunListFilters | undefined) {
  return useQuery(runsQuery(filters));
}
