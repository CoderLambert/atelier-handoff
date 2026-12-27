/**
 * @file 保存工作台快捷设置。
 * @implementation 串行更新快捷配置，保存成功后同步监听器使用的查询缓存。
 * @updated 2026-12-23T04:05:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { shortcutPreferencesSchema, type ShortcutPreferences } from '@shared/shortcuts';
import { api } from '@/api/client';
import { setRuntimeShortcutPreferences } from '@features/shortcuts/shortcut-preferences-runtime';
import { settingsKeys } from './keys';

export function useUpdateShortcutPreferences() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: [...settingsKeys.shortcuts, 'update'],
    scope: { id: 'shortcut-preferences' },
    mutationFn: async (preferences: ShortcutPreferences) =>
      await api('/api/settings/shortcuts', {
        method: 'PATCH',
        body: preferences,
        schema: shortcutPreferencesSchema,
      }),
    onSuccess: async (preferences) => {
      await client.cancelQueries({ queryKey: settingsKeys.shortcuts, exact: true });
      client.setQueryData(settingsKeys.shortcuts, preferences);
      setRuntimeShortcutPreferences(preferences);
    },
  });
}
