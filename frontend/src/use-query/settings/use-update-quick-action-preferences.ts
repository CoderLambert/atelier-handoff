/**
 * @file 保存工作台快捷操作偏好到服务端。
 * @implementation 使用串行 mutation scope 防止连续置顶/取消置顶乱序覆盖，保存成功后同步查询缓存。
 * @updated 2026-12-27T21:23:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { quickActionPreferencesSchema, type QuickActionPreferences } from '@shared/actions';
import { api } from '@/api/client';
import { settingsKeys } from './keys';

export function useUpdateQuickActionPreferences() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: [...settingsKeys.quickActions, 'update'],
    scope: { id: 'quick-action-preferences' },
    mutationFn: async (preferences: QuickActionPreferences) =>
      await api('/api/settings/quick-actions', {
        method: 'PATCH',
        body: preferences,
        schema: quickActionPreferencesSchema,
      }),
    onSuccess: async (preferences) => {
      await client.cancelQueries({ queryKey: settingsKeys.quickActions, exact: true });
      client.setQueryData(settingsKeys.quickActions, preferences);
    },
  });
}
