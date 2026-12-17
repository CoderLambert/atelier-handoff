/**
 * @file 原子更新工作台插件启用偏好（全局或按项目覆写）。
 * @implementation 按单飞队列调用 PATCH /api/settings/plugins，成功后同步更新插件设置与 bootstrap 查询缓存。
 * @updated 2026-12-17T11:45:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  pluginPreferencePatchSchema,
  pluginPreferencesSchema,
  type PluginPreferencePatch,
} from '@shared/plugins';
import type { Bootstrap } from '@/api/types';
import { api } from '@/api/client';
import { keys } from '@/use-query/workspace/keys';
import { pluginKeys } from './keys';
import type { PluginSettingsSnapshot } from './use-plugin-settings';

const updateResponseSchema = z.looseObject({
  preferences: pluginPreferencesSchema,
  pluginId: z.string(),
  enabled: z.boolean().nullable(),
  projectId: z.string().nullable(),
});

export function useUpdatePluginPreference() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: [...pluginKeys.settings, 'update'],
    scope: { id: 'workbench-plugin-preferences' },
    mutationFn: async (patch: PluginPreferencePatch) => {
      const validated = pluginPreferencePatchSchema.parse(patch);
      return updateResponseSchema.parse(
        await api('/api/settings/plugins', { method: 'PATCH', body: validated }),
      );
    },
    onSuccess: async (result) => {
      await client.cancelQueries({ queryKey: pluginKeys.settings, exact: true });
      client.setQueryData<PluginSettingsSnapshot>(pluginKeys.settings, (prev) => ({
        preferences: result.preferences,
        installed: prev?.installed ?? [],
      }));
      client.setQueryData<Bootstrap>(keys.bootstrap, (prev) =>
        prev ? { ...prev, pluginPreferences: result.preferences } : prev,
      );
    },
  });
}
