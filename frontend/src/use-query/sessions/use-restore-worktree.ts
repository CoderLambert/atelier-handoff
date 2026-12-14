/**
 * @file 从快照恢复当前会话的工作树。
 * @implementation 请求运行时核对原目录、分支和文件内容，返回恢复后的会话。
 * @updated 2026-12-14T06:52:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { sessionWorkspaceResponseSchema } from '@/api/session-schemas';
import type { GitRestoreRequest } from '@shared/git/git-workbench';
import { gitKeys } from '../git/keys';

export function useRestoreWorktree(sessionId: string, projectId: string | null) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: GitRestoreRequest) =>
      api('/api/sessions/' + encodeURIComponent(sessionId) + '/worktree/restore', {
        method: 'POST',
        body: { ...body, ...(projectId ? { projectId } : {}) },
        schema: sessionWorkspaceResponseSchema,
      }),
    onSuccess: () => {
      if (projectId) void client.invalidateQueries({ queryKey: gitKeys.project(projectId) });
    },
  });
}
