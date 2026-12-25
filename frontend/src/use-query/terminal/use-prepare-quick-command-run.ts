/**
 * @file 在写入终端前由服务端安全校验并渲染快捷命令或脚本调用行。
 * @implementation 调用 POST /api/terminals/quick-commands/prepare-run 直接传递对象请求体并由 schema 校验返回结构。
 * @updated 2026-12-25T09:12:00-08:00
 */
import { useMutation } from '@tanstack/react-query';
import {
  quickCommandPrepareRunResponseSchema,
  type QuickCommandPrepareRunRequest,
} from '@shared/terminal/quick-commands';
import { api } from '@/api/client';

export function usePrepareQuickCommandRun(projectId: string | null) {
  return useMutation({
    mutationFn: async (input: Omit<QuickCommandPrepareRunRequest, 'projectId'>) =>
      api('/api/terminals/quick-commands/prepare-run', {
        method: 'POST',
        body: {
          ...input,
          ...(projectId ? { projectId } : {}),
        },
        schema: quickCommandPrepareRunResponseSchema,
      }),
  });
}
