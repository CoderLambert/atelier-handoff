/**
 * @file 查询 Git 分支对比（baseRef..headRef）包含的提交列表。
 * @implementation 复用 React Query api 客户端与 gitHistorySchema 契约，按 worktreeId/baseRef/headRef 隔离缓存键。
 * @updated 2026-12-29T20:50:00-06:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitHistorySchema } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

const COMPARE_STALE_MS = 60_000;

export function useGitCompareCommits(
  projectId: string,
  worktreeId: string,
  baseRef: string,
  headRef: string,
  enabled = true,
) {
  const active = Boolean(enabled && projectId && worktreeId && baseRef && headRef);
  return useQuery({
    queryKey: [
      ...gitKeys.project(projectId),
      'compare-commits',
      worktreeId,
      baseRef,
      headRef,
    ] as const,
    queryFn: active
      ? ({ signal }) => {
          const query = new URLSearchParams({
            worktreeId,
            baseRef,
            headRef,
          }).toString();
          return api(`${gitUrl(projectId)}/compare-commits?${query}`, {
            signal,
            schema: gitHistorySchema,
          });
        }
      : skipToken,
    staleTime: COMPARE_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
