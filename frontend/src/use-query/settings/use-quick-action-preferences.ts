/**
 * @file 读取工作台快捷操作偏好（置顶项与二次确认覆盖）。
 * @implementation 通过独立查询键获取后端 SQLite 持久化的快捷操作偏好，并在响应边界做 Zod 校验。
 * @updated 2026-12-27T21:23:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { quickActionPreferencesSchema } from '@shared/actions';
import { api } from '@/api/client';
import { settingsKeys } from './keys';

export function useQuickActionPreferences() {
  return useQuery({
    queryKey: settingsKeys.quickActions,
    queryFn: async ({ signal }) =>
      await api('/api/settings/quick-actions', {
        signal,
        schema: quickActionPreferencesSchema,
      }),
    staleTime: Infinity,
    retry: false,
  });
}
