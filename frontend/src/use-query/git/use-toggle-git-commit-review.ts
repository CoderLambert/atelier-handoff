/**
 * @file 切换并持久化指定 Git 提交中单个文件的已审状态。
 * @implementation 通过 TanStack Query 对接 PUT /commits/:oid/reviews 接口，支持零延迟乐观更新与失败自动回滚。
 * @updated 2026-12-29T04:36:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import {
  gitCommitFileReviewSchema,
  type GitCommitFileReview,
  type GitCommitReviewStateResponse,
} from '@shared/git/commit-reviews';
import { gitKeys, gitUrl } from './keys';

const gitCommitFileReviewResponseSchema = z.strictObject({
  file: gitCommitFileReviewSchema,
});

function applyOptimisticViewed(
  current: GitCommitReviewStateResponse | undefined,
  projectId: string,
  commitOid: string,
  filePath: string,
  viewed: boolean,
): GitCommitReviewStateResponse {
  const now = new Date().toISOString();
  const baseFiles = current?.files ?? [];
  const index = baseFiles.findIndex((item) => item.filePath === filePath);
  if (index < 0) {
    const nextItem: GitCommitFileReview = {
      projectId,
      commitOid,
      filePath,
      viewed,
      note: '',
      updatedAt: now,
    };
    return {
      commitOid,
      files: [...baseFiles, nextItem],
    };
  }
  const nextFiles = baseFiles.map((item, idx) =>
    idx === index ? { ...item, viewed, updatedAt: now } : item,
  );
  return {
    commitOid,
    files: nextFiles,
  };
}

export function useToggleGitCommitReview(projectId: string, commitOid?: string) {
  const queryClient = useQueryClient();
  const queryKey = gitKeys.commitReviews(projectId, commitOid);

  return useMutation({
    mutationFn: async (vars: { filePath: string; viewed: boolean }) => {
      if (!commitOid) throw new Error('Missing commitOid');
      return api(gitUrl(projectId) + '/commits/' + encodeURIComponent(commitOid) + '/reviews', {
        method: 'PUT',
        body: { filePath: vars.filePath, viewed: vars.viewed },
        schema: gitCommitFileReviewResponseSchema,
      });
    },
    onMutate: async (vars) => {
      if (!commitOid) return { previous: undefined };
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<GitCommitReviewStateResponse>(queryKey);
      queryClient.setQueryData<GitCommitReviewStateResponse>(queryKey, (current) =>
        applyOptimisticViewed(current, projectId, commitOid, vars.filePath, vars.viewed),
      );
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(queryKey, context.previous);
      } else {
        queryClient.removeQueries({ queryKey });
      }
    },
    onSuccess: (response) => {
      if (!commitOid) return;
      queryClient.setQueryData<GitCommitReviewStateResponse>(queryKey, (current) => {
        const baseFiles = current?.files ?? [];
        const index = baseFiles.findIndex((item) => item.filePath === response.file.filePath);
        if (index < 0) {
          return { commitOid, files: [...baseFiles, response.file] };
        }
        return {
          commitOid,
          files: baseFiles.map((item, idx) => (idx === index ? response.file : item)),
        };
      });
    },
  });
}
