/**
 * @file 查询指定 Git 提交的已审文件状态。
 * @implementation 通过 TanStack Query 对接 GET /commits/:oid/reviews 接口，并返回按 filePath 归并的已审集合。
 * @updated 2026-12-29T04:36:00-08:00
 */
import { useMemo } from 'react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitCommitReviewStateResponseSchema } from '@shared/git/commit-reviews';
import { gitKeys, gitUrl } from './keys';

export function useGitCommitReviews(projectId: string, commitOid?: string) {
  const queryKey = useMemo(
    () => gitKeys.commitReviews(projectId, commitOid),
    [commitOid, projectId],
  );

  const query = useQuery({
    queryKey,
    queryFn: commitOid
      ? ({ signal }) =>
          api(gitUrl(projectId) + '/commits/' + encodeURIComponent(commitOid) + '/reviews', {
            signal,
            schema: gitCommitReviewStateResponseSchema,
          })
      : skipToken,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const viewedPaths = useMemo(() => {
    const next = new Set<string>();
    const files = query.data?.files;
    if (!files) return next;
    for (const item of files) {
      if (item.viewed) next.add(item.filePath);
    }
    return next;
  }, [query.data]);

  return {
    viewedPaths,
    isLoading: query.isLoading,
    error: query.error,
  };
}
