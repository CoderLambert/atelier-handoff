/**
 * @file 拉取运行中定时脚本的内存实时日志快照。
 * @implementation 仅在运行记录处于 dispatched 且本地实时 Store 尚无缓冲时请求一次，补齐晚打开历史面板前的早期输出。
 * @updated 2026-12-29T04:05:00-08:00
 */
import { queryOptions, useQuery } from '@tanstack/react-query';
import { scheduleRunLiveOutputResponseSchema } from '@shared/schedules';
import { api } from '@/api/client';
import { scheduleKeys, scheduleRunLiveEndpoint } from './keys';

export const liveScriptOutputQuery = (taskId?: string, runId?: string, enabled = false) =>
  queryOptions({
    queryKey: scheduleKeys.liveOutput(taskId ?? '', runId ?? ''),
    enabled: Boolean(enabled && taskId && runId),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      if (!taskId || !runId) return { active: false as const };
      return api(scheduleRunLiveEndpoint(taskId, runId), {
        signal,
        schema: scheduleRunLiveOutputResponseSchema,
      });
    },
  });

export function useLiveScriptOutput(taskId?: string, runId?: string, enabled = false) {
  return useQuery(liveScriptOutputQuery(taskId, runId, enabled));
}
