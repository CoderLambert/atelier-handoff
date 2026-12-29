/**
 * @file 查询指定提交的文件变更摘要列表与总增删统计。
 * @implementation 按项目和完整提交 SHA 长效缓存，关闭窗口聚焦自动重拉，避免反复请求不可变提交元数据。
 * @updated 2026-12-28T23:51:00-08:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitCommitDetailSummarySchema } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

const IMMUTABLE_COMMIT_STALE_MS = 10 * 60_000;

export function useGitCommitFiles(projectId: string, oid?: string) {
  return useQuery({
    queryKey: gitKeys.commitFiles(projectId, oid),
    queryFn: oid
      ? ({ signal }) =>
          api(gitUrl(projectId) + '/commits/' + encodeURIComponent(oid) + '/summary', {
            signal,
            schema: gitCommitDetailSummarySchema,
          })
      : skipToken,
    staleTime: IMMUTABLE_COMMIT_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
