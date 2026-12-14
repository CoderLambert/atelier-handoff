/**
 * @file 查询当前受管工作树存储目录配置与是否允许修改状态。
 * @implementation 读取 GET /api/settings/worktree-root 并缓存于 settingsKeys.worktreeRoot。
 * @updated 2026-12-07T08:45:00-06:00
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { worktreeRootSettingsSchema } from '@shared/git/worktree-root';
import { settingsKeys } from './keys';

export function useWorktreeRoot() {
  return useQuery({
    queryKey: settingsKeys.worktreeRoot,
    queryFn: ({ signal }) =>
      api('/api/settings/worktree-root', {
        signal,
        schema: worktreeRootSettingsSchema,
      }),
    staleTime: 10_000,
  });
}
