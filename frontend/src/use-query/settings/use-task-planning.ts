/**
 * @file 查询工作台的任务规划设置。
 * @implementation 向设置 HTTP API 发起可取消查询，并用共享 schema 校验响应。
 * @updated 2026-12-14T05:25:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { taskPlanningSettingsSchema } from '@shared/run/task-planning';
import { api } from '@/api/client';
import { settingsKeys } from './keys';

export function useTaskPlanning() {
  return useQuery({
    queryKey: settingsKeys.taskPlanning,
    queryFn: ({ signal }) =>
      api('/api/settings/task-planning', {
        signal,
        schema: taskPlanningSettingsSchema,
      }),
    retry: false,
    refetchOnWindowFocus: false,
  });
}
