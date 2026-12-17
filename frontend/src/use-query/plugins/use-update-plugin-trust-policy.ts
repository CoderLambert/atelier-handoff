/**
 * @file 原子更新 Tier 2 受信宿主扩展全局策略总开关（allowTrustedHostPlugins）。
 * @implementation 调用 PATCH /api/settings/plugins 并同步刷新插件设置与 bootstrap 缓存，供设置页总开关使用。
 * @updated 2026-12-17T21:50:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  pluginPreferencesSchema,
  pluginTrustPolicyPatchSchema,
  type PluginTrustPolicyPatch,
} from '@shared/plugins';
import type { Bootstrap } from '@/api/types';
import { api } from '@/api/client';
import { keys } from '@/use-query/workspace/keys';
import { pluginKeys } from './keys';
import type { PluginSettingsSnapshot } from './use-plugin-settings';

const updateTrustPolicyResponseSchema = z.looseObject({
  preferences: pluginPreferencesSchema,
  allowTrustedHostPlugins: z.boolean(),
});

export function useUpdatePluginTrustPolicy() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: [...pluginKeys.settings, 'trust-policy'],
    scope: { id: 'workbench-plugin-preferences' },
    mutationFn: async (patch: PluginTrustPolicyPatch) => {
      const validated = pluginTrustPolicyPatchSchema.parse(patch);
      return api('/api/settings/plugins', {
        method: 'PATCH',
        body: validated,
        schema: updateTrustPolicyResponseSchema,
      });
    },
    onSuccess: async (result) => {
      await client.cancelQueries({ queryKey: pluginKeys.settings, exact: true });
      const prevSettings = client.getQueryData<PluginSettingsSnapshot>(pluginKeys.settings);
      if (prevSettings) {
        client.setQueryData<PluginSettingsSnapshot>(pluginKeys.settings, {
          ...prevSettings,
          preferences: result.preferences,
        });
      } else {
        void client.invalidateQueries({ queryKey: pluginKeys.settings, exact: true });
      }
      client.setQueryData<Bootstrap>(keys.bootstrap, (prev) =>
        prev ? { ...prev, pluginPreferences: result.preferences } : prev,
      );
    },
  });
}
