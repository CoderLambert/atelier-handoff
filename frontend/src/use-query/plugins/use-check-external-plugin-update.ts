/**
 * @file 检查已安装外部插件的远端或本地更新。
 * @implementation 调用 POST /api/plugins/external/check-update 返回最新版本、Commit SHA 与新增权限差异。
 * @updated 2026-12-17T16:35:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import {
  externalPluginCheckUpdateResponseSchema,
  type ExternalPluginCheckUpdateResponse,
} from '@shared/plugins';
import { api } from '@/api/client';

export function useCheckExternalPluginUpdate() {
  return useMutation<ExternalPluginCheckUpdateResponse, Error, { pluginId: string }>({
    mutationFn: ({ pluginId }) =>
      api('/api/plugins/external/check-update', {
        method: 'POST',
        body: JSON.stringify({ pluginId }),
        schema: externalPluginCheckUpdateResponseSchema,
      }),
  });
}
