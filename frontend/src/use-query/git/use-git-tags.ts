/**
 * @file 查询项目指定工作树的 Git 标签列表。
 * @implementation 使用 React Query api 客户端与 gitTagSchema 数组契约，按 projectId 与 worktreeId 隔离缓存键。
 * @updated 2026-12-29T21:35:00-06:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import { gitTagSchema } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

const gitTagListSchema = z.array(gitTagSchema);
const TAGS_STALE_MS = 30_000;

export function useGitTags(projectId: string, worktreeId: string, enabled = true) {
  const active = Boolean(enabled && projectId && worktreeId);
  return useQuery({
    queryKey: [...gitKeys.live(projectId), 'tags', worktreeId] as const,
    queryFn: active
      ? ({ signal }) => {
          const query = new URLSearchParams({ worktreeId }).toString();
          return api(`${gitUrl(projectId)}/tags?${query}`, {
            signal,
            schema: gitTagListSchema,
          });
        }
      : skipToken,
    staleTime: TAGS_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
