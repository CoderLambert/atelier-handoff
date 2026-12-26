/**
 * @file 查询单个实时任务日志流（LogStream）的步骤进度与状态元数据。
 * @implementation 结合 TanStack Query、SSE 重连自动刷新与 log_stream.updated 事件精准失效，在任务运行期间实时同步步骤状态与退出码。
 * @updated 2026-12-26T12:25:00+08:00
 */
import { useEffect } from 'react';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { logStreamMetaSchema, type LogStreamMeta } from '@shared/log-streams';
import { api } from '@/api/client';
import { subscribeLogStreamUpdatedEvents } from './events-bus';
import { logStreamKeys } from './keys';

export function fetchLogStreamMeta(streamId: string, signal?: AbortSignal): Promise<LogStreamMeta> {
  return api(`/api/log-streams/${encodeURIComponent(streamId)}`, {
    signal,
    schema: logStreamMetaSchema,
  });
}

export function useLogStreamMeta(
  streamId: string | null | undefined,
  options?: { readonly enabled?: boolean },
) {
  const queryClient = useQueryClient();
  const enabled = (options?.enabled ?? true) && Boolean(streamId);

  useEffect(() => {
    if (!enabled || !streamId) return;
    return subscribeLogStreamUpdatedEvents((event) => {
      if (event.streamId !== streamId) return;
      const current = queryClient.getQueryData<LogStreamMeta>(logStreamKeys.meta(streamId));
      if (
        !current ||
        current.status !== event.status ||
        current.activeStepIndex !== event.activeStepIndex
      ) {
        void queryClient.invalidateQueries({ queryKey: logStreamKeys.meta(streamId) });
      }
    });
  }, [enabled, queryClient, streamId]);

  return useQuery({
    queryKey: logStreamKeys.meta(streamId ?? ''),
    queryFn: enabled && streamId ? ({ signal }) => fetchLogStreamMeta(streamId, signal) : skipToken,
    meta: { refreshOnSseReconnect: true },
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 2_500 : false),
    staleTime: 1_000,
  });
}
