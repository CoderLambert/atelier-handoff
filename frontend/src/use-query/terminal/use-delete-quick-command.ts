/**
 * @file 删除或隐藏终端快捷命令与脚本。
 * @implementation 调用 DELETE /api/terminals/quick-commands/:id 并按 scope 刷新项目缓存或全部快捷命令前缀缓存。
 * @updated 2026-12-25T09:12:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import { terminalKeys } from './keys';

const quickCommandDeleteResponseSchema = z.looseObject({
  removed: z.boolean(),
});

export function useDeleteQuickCommand(projectId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; scope: 'project' | 'global' | 'builtin' }) => {
      const params = new URLSearchParams({ scope: input.scope });
      if (projectId) params.set('projectId', projectId);
      await api(
        `/api/terminals/quick-commands/${encodeURIComponent(input.id)}?${params.toString()}`,
        { method: 'DELETE', schema: quickCommandDeleteResponseSchema },
      );
    },
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey:
          variables.scope === 'project'
            ? terminalKeys.quickCommands(projectId)
            : terminalKeys.quickCommandsAll,
      });
    },
  });
}
