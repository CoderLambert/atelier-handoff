/**
 * @file 一键清空指定 Git 提交的已审文件状态。
 * @implementation 通过 TanStack Query 对接 DELETE /commits/:oid/reviews 接口，支持乐观清空与失败自动回滚。
 * @updated 2026-12-29T04:36:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import {
  gitCommitReviewClearResponseSchema,
  type GitCommitReviewStateResponse,
} from '@shared/git/commit-reviews';
import { gitKeys, gitUrl } from './keys';

export function useClearGitCommitReviews(projectId: string, commitOid?: string) {
  const queryClient = useQueryClient();
  const queryKey = gitKeys.commitReviews(projectId, commitOid);

  return useMutation({
    mutationFn: async () => {
      if (!commitOid) throw new Error('Missing commitOid');
      return api(gitUrl(projectId) + '/commits/' + encodeURIComponent(commitOid) + '/reviews', {
        method: 'DELETE',
        schema: gitCommitReviewClearResponseSchema,
      });
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<GitCommitReviewStateResponse>(queryKey);
      if (commitOid) {
        queryClient.setQueryData<GitCommitReviewStateResponse>(queryKey, (current) => ({
          commitOid,
          files: (current?.files ?? []).map((item) => ({ ...item, viewed: false })),
        }));
      }
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(queryKey, context.previous);
      } else {
        queryClient.removeQueries({ queryKey });
      }
    },
  });
}
