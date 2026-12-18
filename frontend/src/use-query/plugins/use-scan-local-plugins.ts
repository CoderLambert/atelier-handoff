/**
 * @file 扫描用户选择的本地目录及其子目录以发现可安装的外部插件。
 * @implementation 调用 POST /api/plugins/external/scan-local，支持传入 AbortSignal 取消过期扫描，返回有效插件列表并在服务端为本次会话授权对应路径。
 * @updated 2026-12-18T17:58:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import {
  externalPluginScanLocalResponseSchema,
  type ExternalPluginScanLocalResponse,
} from '@shared/plugins';
import { api } from '@/api/client';

export interface ScanLocalPluginsVariables {
  readonly path: string;
  readonly signal?: AbortSignal;
}

export function useScanLocalPlugins() {
  return useMutation<ExternalPluginScanLocalResponse, Error, ScanLocalPluginsVariables>({
    mutationFn: ({ path, signal }) =>
      api('/api/plugins/external/scan-local', {
        method: 'POST',
        body: { path },
        signal,
        schema: externalPluginScanLocalResponseSchema,
      }),
  });
}
