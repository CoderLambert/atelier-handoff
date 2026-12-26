/**
 * @file 查询单个定时任务的运行历史记录。
 * @implementation 按 taskId 懒加载最近触发记录，支持按需刷新。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { queryOptions, useQuery } from '@tanstack/react-query';
import { scheduledTaskRunListResponseSchema } from '@shared/schedules';
import { api } from '@/api/client';
import { scheduleKeys, scheduleRunsEndpoint } from './keys';

export const scheduleRunsQuery = (taskId?: string, limit = 50) =>
  queryOptions({
    queryKey: scheduleKeys.runs(taskId ?? ''),
    meta: { refreshOnSseReconnect: true },
    enabled: Boolean(taskId),
    queryFn: async ({ signal }) => {
      if (!taskId) return [];
      const result = await api(scheduleRunsEndpoint(taskId, limit), {
        signal,
        schema: scheduledTaskRunListResponseSchema,
      });
      return result.items;
    },
  });

export function useScheduleRuns(taskId?: string, limit = 50) {
  return useQuery(scheduleRunsQuery(taskId, limit));
}
