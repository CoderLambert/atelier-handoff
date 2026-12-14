/**
 * @file 保存应用配置及任务执行限制。
 * @implementation 通过独立 mutation 提交配置，成功后更新配置快照，并使模型目录和启动信息失效。
 * @updated 2026-12-02T23:57:00-06:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AppConfig, WebSearchSecretProvider } from '@shared/types';
import { apiLegacy } from '@/api/client';
import type { ConfigInfo } from '@/api/types';
import { settingsKeys } from './keys';

export function useUpdateAppConfig() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: settingsKeys.updateConfig,
    retry: false,
    mutationFn: (
      config: Partial<AppConfig> & {
        providerSecrets?: Record<string, string | null>;
        webSearchSecrets?: Partial<Record<WebSearchSecretProvider, string | null>>;
        voiceSttSecret?: string | null;
      },
    ) => apiLegacy<ConfigInfo>('/api/config', { method: 'PATCH', body: config }),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: settingsKeys.config, exact: true });
      client.setQueryData(settingsKeys.config, data);
      void client.invalidateQueries({ queryKey: settingsKeys.models });
      void client.invalidateQueries({ queryKey: ['bootstrap'] });
    },
  });
}
