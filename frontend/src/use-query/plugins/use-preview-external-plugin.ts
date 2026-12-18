/**
 * @file 预览待安装的外部插件来源（GitHub URL 或受控本地目录）并拉取清单与权限申请。
 * @implementation 调用 POST /api/plugins/external/preview，支持传入 AbortSignal 取消过期请求，返回锁定 Commit SHA、文件列表与增量权限供用户审阅。
 * @updated 2026-12-18T17:58:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import {
  externalPluginPreviewResponseSchema,
  type ExternalPluginPreviewResponse,
} from '@shared/plugins';
import { api } from '@/api/client';

export interface PreviewExternalPluginVariables {
  readonly source: string;
  readonly signal?: AbortSignal;
}

export function usePreviewExternalPlugin() {
  return useMutation<ExternalPluginPreviewResponse, Error, PreviewExternalPluginVariables>({
    mutationFn: ({ source, signal }) =>
      api('/api/plugins/external/preview', {
        method: 'POST',
        body: { source },
        signal,
        schema: externalPluginPreviewResponseSchema,
      }),
  });
}
