/**
 * @file 执行外部插件授权安装或版本升级。
 * @implementation 调用 POST /api/plugins/external/install，成功后刷新插件目录与 bootstrap 缓存。
 * @updated 2026-12-17T16:35:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  externalPluginInstallResponseSchema,
  type ExternalPluginInstallRequest,
  type ExternalPluginInstallResponse,
} from '@shared/plugins';
import { api } from '@/api/client';
import { keys } from '../workspace/keys';
import { pluginKeys } from './keys';

export function useInstallExternalPlugin() {
  const queryClient = useQueryClient();
  return useMutation<ExternalPluginInstallResponse, Error, ExternalPluginInstallRequest>({
    mutationFn: (payload) =>
      api('/api/plugins/external/install', {
        method: 'POST',
        body: JSON.stringify(payload),
        schema: externalPluginInstallResponseSchema,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pluginKeys.all });
      void queryClient.invalidateQueries({ queryKey: keys.bootstrap });
    },
  });
}
