/**
 * @file 删除或隐藏终端快捷命令与脚本。
 * @implementation 调用 DELETE /api/terminals/quick-commands/:id 并刷新快捷命令缓存。
 * @updated 2026-12-25T20:45:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { terminalKeys } from './keys';

export function useDeleteQuickCommand(projectId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; scope: 'project' | 'global' | 'builtin' }) => {
      const params = new URLSearchParams({ scope: input.scope });
      if (projectId) params.set('projectId', projectId);
      await api(
        `/api/terminals/quick-commands/${encodeURIComponent(input.id)}?${params.toString()}`,
        { method: 'DELETE' },
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: terminalKeys.quickCommands(projectId) });
    },
  });
}
