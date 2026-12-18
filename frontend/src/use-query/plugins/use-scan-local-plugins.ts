/**
 * @file 扫描用户选择的本地目录及其子目录以发现可安装的外部插件。
 * @implementation 调用 POST /api/plugins/external/scan-local，返回有效插件列表并在服务端为本次会话授权对应路径，免去手动配置环境变量。
 * @updated 2026-12-18T11:15:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import {
  externalPluginScanLocalResponseSchema,
  type ExternalPluginScanLocalResponse,
} from '@shared/plugins';
import { api } from '@/api/client';

export function useScanLocalPlugins() {
  return useMutation<ExternalPluginScanLocalResponse, Error, { path: string }>({
    mutationFn: ({ path }) =>
      api('/api/plugins/external/scan-local', {
        method: 'POST',
        body: { path },
        schema: externalPluginScanLocalResponseSchema,
      }),
  });
}
