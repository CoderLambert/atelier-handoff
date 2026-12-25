/**
 * @file 新增或更新终端快捷命令与脚本。
 * @implementation 调用 POST /api/terminals/quick-commands 并刷新当前项目的快捷命令缓存。
 * @updated 2026-12-25T20:45:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  quickCommandsListResponseSchema,
  type QuickCommandUpsertRequest,
} from '@shared/terminal/quick-commands';
import { api } from '@/api/client';
import { terminalKeys } from './keys';

export function useUpsertQuickCommand(projectId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: QuickCommandUpsertRequest) =>
      quickCommandsListResponseSchema.shape.commands.element.parse(
        await api('/api/terminals/quick-commands', {
          method: 'POST',
          body: JSON.stringify({
            ...input,
            ...(input.scope === 'project' && projectId ? { projectId } : {}),
          }),
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: terminalKeys.quickCommands(projectId) });
    },
  });
}
