/**
 * @file 卸载已安装的外部插件并支持可选清除该插件的 PluginStorage 数据。
 * @implementation 调用 DELETE /api/plugins/external/:pluginId?clearData=...，成功后刷新插件目录与 bootstrap 缓存。
 * @updated 2026-12-17T16:35:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  externalPluginUninstallResponseSchema,
  type ExternalPluginUninstallResponse,
} from '@shared/plugins';
import { api } from '@/api/client';
import { keys } from '../workspace/keys';
import { pluginKeys } from './keys';

export function useUninstallExternalPlugin() {
  const queryClient = useQueryClient();
  return useMutation<
    ExternalPluginUninstallResponse,
    Error,
    { pluginId: string; clearData: boolean }
  >({
    mutationFn: ({ pluginId, clearData }) => {
      const params = new URLSearchParams({ clearData: clearData ? 'true' : 'false' });
      return api(`/api/plugins/external/${encodeURIComponent(pluginId)}?${params.toString()}`, {
        method: 'DELETE',
        schema: externalPluginUninstallResponseSchema,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pluginKeys.all });
      void queryClient.invalidateQueries({ queryKey: keys.bootstrap });
    },
  });
}
