/**
 * @file 新增或更新终端快捷命令与脚本。
 * @implementation 调用 POST /api/terminals/quick-commands 直接传递对象请求体，并按 scope 精准失效项目缓存或全部快捷命令前缀缓存。
 * @updated 2026-12-25T09:12:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  quickCommandWithBodySchema,
  type QuickCommandUpsertRequest,
} from '@shared/terminal/quick-commands';
import { api } from '@/api/client';
import { terminalKeys } from './keys';

export function useUpsertQuickCommand(projectId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: QuickCommandUpsertRequest) =>
      api('/api/terminals/quick-commands', {
        method: 'POST',
        body: {
          ...input,
          ...(input.scope === 'project' && projectId ? { projectId } : {}),
        },
        schema: quickCommandWithBodySchema,
      }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey:
          variables.scope === 'global'
            ? terminalKeys.quickCommandsAll
            : terminalKeys.quickCommands(projectId),
      });
    },
  });
}
