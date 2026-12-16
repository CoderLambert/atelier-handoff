/**
 * @file 提交工作树安全删除或快照回收请求并同步刷新 Git 与会话缓存。
 * @implementation 调用 POST /worktrees/:worktreeId/remove，完成后失效项目 Git 概览及被解绑会话的快照缓存。
 * @updated 2026-12-16T08:41:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/api/client';
import {
  gitRemoveWorktreeResponse,
  type GitRemoveWorktreeRequest,
  type GitRemoveWorktreeResponse,
} from '@shared/git/git-workbench';
import { sessionKeys } from '@/use-query/sessions/keys';
import { gitKeys, gitTreeUrl } from './keys';

export interface RemoveWorktreeMutationInput {
  worktreeId: string;
  body: GitRemoveWorktreeRequest;
}

export function useRemoveWorktree(projectId: string) {
  const client = useQueryClient();
  return useMutation<GitRemoveWorktreeResponse, unknown, RemoveWorktreeMutationInput>({
    mutationFn: ({ worktreeId, body }) =>
      api(gitTreeUrl(projectId, worktreeId) + '/remove', {
        method: 'POST',
        body,
        schema: gitRemoveWorktreeResponse,
      }),
    onSuccess: (data) => {
      void client.invalidateQueries({ queryKey: gitKeys.project(projectId) });
      for (const sessionId of data.unboundSessionIds) {
        void client.invalidateQueries({ queryKey: sessionKeys.snapshot(sessionId) });
      }
    },
    onError: (error) => {
      if (!(error instanceof ApiError && (error.status === 400 || error.status === 409))) {
        void client.invalidateQueries({ queryKey: gitKeys.project(projectId) });
      }
    },
  });
}
