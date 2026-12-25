/**
 * @file 恢复被隐藏或覆盖的内置默认快捷命令。
 * @implementation 调用 POST /api/terminals/quick-commands/restore-builtins 并失效全部快捷命令前缀缓存。
 * @updated 2026-12-25T09:12:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import { terminalKeys } from './keys';

const quickCommandRestoreResponseSchema = z.looseObject({
  restored: z.number().int().nonnegative(),
});

export function useRestoreBuiltinQuickCommands(projectId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
      await api(`/api/terminals/quick-commands/restore-builtins${query}`, {
        method: 'POST',
        schema: quickCommandRestoreResponseSchema,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: terminalKeys.quickCommandsAll });
    },
  });
}
