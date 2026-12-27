/**
 * @file 读取工作台插件开关偏好与已安装外部插件目录。
 * @implementation 复用 bootstrap 首屏快照作为初值，消除工作区启动期的额外插件设置请求并在边界执行 Zod 校验。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import {
  installedExternalPluginSchema,
  pluginPreferencesSchema,
  type InstalledExternalPlugin,
  type PluginPreferences,
} from '@shared/plugins';
import { api } from '@/api/client';
import { pluginKeys } from './keys';

export const pluginSettingsResponseSchema = z.looseObject({
  preferences: pluginPreferencesSchema,
  installed: z.array(installedExternalPluginSchema).default([]),
});

export type PluginSettingsSnapshot = z.infer<typeof pluginSettingsResponseSchema>;

export function usePluginSettings(initial?: {
  preferences?: PluginPreferences;
  installed?: InstalledExternalPlugin[];
}) {
  const initialData =
    initial?.preferences !== undefined
      ? {
          preferences: initial.preferences,
          installed: initial.installed ?? [],
        }
      : undefined;

  return useQuery({
    queryKey: pluginKeys.settings,
    meta: { refreshOnSseReconnect: true },
    queryFn: async ({ signal }) =>
      await api('/api/settings/plugins', { signal, schema: pluginSettingsResponseSchema }),
    initialData,
    staleTime: Infinity,
    retry: false,
  });
}
