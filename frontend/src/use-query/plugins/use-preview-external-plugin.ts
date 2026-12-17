/**
 * @file 预览待安装的外部插件来源（GitHub URL 或受控本地目录）并拉取清单与权限申请。
 * @implementation 调用 POST /api/plugins/external/preview，返回锁定 Commit SHA、文件列表与增量权限供用户审阅。
 * @updated 2026-12-17T16:35:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import {
  externalPluginPreviewResponseSchema,
  type ExternalPluginPreviewResponse,
} from '@shared/plugins';
import { api } from '@/api/client';

export function usePreviewExternalPlugin() {
  return useMutation<ExternalPluginPreviewResponse, Error, { source: string }>({
    mutationFn: ({ source }) =>
      api('/api/plugins/external/preview', {
        method: 'POST',
        body: JSON.stringify({ source }),
        schema: externalPluginPreviewResponseSchema,
      }),
  });
}
