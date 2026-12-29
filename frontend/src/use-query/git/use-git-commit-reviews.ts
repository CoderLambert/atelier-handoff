/**
 * @file 查询与持久化更新指定提交的已审文件状态。
 * @implementation 通过 TanStack Query 对接 SQLite v35 REST 接口，支持零延迟乐观更新、失败自动回滚与一键清空当前提交的已审记录。
 * @updated 2026-12-29T03:45:00-08:00
 */
import { useCallback, useMemo } from 'react';
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import {
  gitCommitFileReviewSchema,
  gitCommitReviewClearResponseSchema,
  gitCommitReviewStateResponseSchema,
  type GitCommitFileReview,
  type GitCommitReviewStateResponse,
} from '@shared/git/commit-reviews';
import { gitKeys, gitUrl } from './keys';

const gitCommitFileReviewResponseSchema = z.strictObject({
  file: gitCommitFileReviewSchema,
});

function buildReviewsUrl(projectId: string, commitOid: string): string {
  return gitUrl(projectId) + '/commits/' + encodeURIComponent(commitOid) + '/reviews';
}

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

export function useGitCommitReviews(projectId: string, commitOid?: string) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(
    () => gitKeys.commitReviews(projectId, commitOid),
    [commitOid, projectId],
  );

  const query = useQuery({
    queryKey,
    queryFn: commitOid
      ? ({ signal }) =>
          api(buildReviewsUrl(projectId, commitOid), {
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

  const toggleMutation = useMutation({
    mutationFn: async (vars: { filePath: string; viewed: boolean }) => {
      if (!commitOid) throw new Error('Missing commitOid');
      return api(buildReviewsUrl(projectId, commitOid), {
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

  const clearMutation = useMutation({
    mutationFn: async () => {
      if (!commitOid) throw new Error('Missing commitOid');
      return api(buildReviewsUrl(projectId, commitOid), {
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

  const toggleFileViewed = useCallback(
    (filePath: string, viewed: boolean) => {
      if (!commitOid || !filePath) return;
      toggleMutation.mutate({ filePath, viewed });
    },
    [commitOid, toggleMutation],
  );

  const clearCommitViewed = useCallback(() => {
    if (!commitOid) return;
    clearMutation.mutate();
  }, [clearMutation, commitOid]);

  return {
    viewedPaths,
    isLoading: query.isLoading,
    error: query.error,
    toggleFileViewed,
    clearCommitViewed,
    isClearing: clearMutation.isPending,
  };
}
