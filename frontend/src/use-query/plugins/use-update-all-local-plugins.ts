/**
 * @file 一键检查并热更新全部已安装的本地外部插件。
 * @implementation 调用 POST /api/plugins/external/update-all-local，成功后刷新插件目录与 bootstrap 缓存。
 * @updated 2026-12-18T14:40:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  externalPluginUpdateAllLocalResponseSchema,
  type ExternalPluginUpdateAllLocalResponse,
} from '@shared/plugins';
import { api } from '@/api/client';
import { keys } from '../workspace/keys';
import { pluginKeys } from './keys';

export function useUpdateAllLocalPlugins() {
  const queryClient = useQueryClient();
  return useMutation<ExternalPluginUpdateAllLocalResponse, Error, void>({
    mutationFn: () =>
      api('/api/plugins/external/update-all-local', {
        method: 'POST',
        body: {},
        schema: externalPluginUpdateAllLocalResponseSchema,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pluginKeys.all });
      void queryClient.invalidateQueries({ queryKey: keys.bootstrap });
    },
  });
}
