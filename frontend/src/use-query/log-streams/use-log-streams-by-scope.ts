/**
 * @file 按业务作用域查询活跃或近期已完成的任务日志流列表。
 * @implementation 支持按 projectId、scopeKind、scopeId 或 scopePrefix 检索最新日志流，用于面板重开后自动恢复进度视图。
 * @updated 2026-12-26T12:25:00+08:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { logStreamListResponseSchema, type LogStreamListResponse } from '@shared/log-streams';
import { api } from '@/api/client';
import { logStreamKeys, type LogStreamScopeQuery } from './keys';

export function fetchLogStreamsByScope(
  filter: LogStreamScopeQuery,
  signal?: AbortSignal,
): Promise<LogStreamListResponse> {
  const params = new URLSearchParams();
  if (filter.projectId) params.set('projectId', filter.projectId);
  if (filter.scopeKind) params.set('scopeKind', filter.scopeKind);
  if (filter.scopeId) params.set('scopeId', filter.scopeId);
  if (filter.scopePrefix) params.set('scopePrefix', filter.scopePrefix);
  if (filter.limit !== undefined) params.set('limit', String(filter.limit));
  const qs = params.toString();
  return api(`/api/log-streams${qs ? `?${qs}` : ''}`, {
    signal,
    schema: logStreamListResponseSchema,
  });
}

export function useLogStreamsByScope(
  filter: LogStreamScopeQuery,
  options?: { readonly enabled?: boolean },
) {
  const enabled = options?.enabled ?? true;
  return useQuery({
    queryKey: logStreamKeys.list(filter),
    queryFn: enabled ? ({ signal }) => fetchLogStreamsByScope(filter, signal) : skipToken,
    meta: { refreshOnSseReconnect: true },
    staleTime: 2_000,
  });
}
