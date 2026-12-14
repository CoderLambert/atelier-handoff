/**
 * @file 更新或重置受管工作树存储目录配置。
 * @implementation 调用 PATCH /api/settings/worktree-root 并在成功后回填 settingsKeys.worktreeRoot 缓存。
 * @updated 2026-12-07T08:45:00-06:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import {
  worktreeRootSettingsSchema,
  type UpdateWorktreeRootInput,
} from '@shared/git/worktree-root';
import { settingsKeys } from './keys';

export function useUpdateWorktreeRoot() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: [...settingsKeys.worktreeRoot, 'update'] as const,
    mutationFn: (input: UpdateWorktreeRootInput) =>
      api('/api/settings/worktree-root', {
        method: 'PATCH',
        body: input,
        schema: worktreeRootSettingsSchema,
      }),
    onSuccess: (next) => {
      queryClient.setQueryData(settingsKeys.worktreeRoot, next);
    },
  });
}
