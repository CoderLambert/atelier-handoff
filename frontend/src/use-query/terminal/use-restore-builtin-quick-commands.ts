/**
 * @file 恢复被隐藏或覆盖的内置默认快捷命令。
 * @implementation 调用 POST /api/terminals/quick-commands/restore-builtins 并刷新缓存。
 * @updated 2026-12-25T20:45:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { terminalKeys } from './keys';

export function useRestoreBuiltinQuickCommands(projectId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
      await api(`/api/terminals/quick-commands/restore-builtins${query}`, { method: 'POST' });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: terminalKeys.quickCommands(projectId) });
    },
  });
}
