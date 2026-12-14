/**
 * @file 从快照恢复当前会话的工作树。
 * @implementation 请求运行时核对原目录、分支和文件内容，返回恢复后的会话。
 * @updated 2026-11-30T15:10:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiLegacy } from '@/api/client';
import type { GitRestoreRequest, GitSessionWorkspace } from '@shared/git/git-workbench';
import type { Session } from '@shared/types';
import { gitKeys } from '../git/keys';

export function useRestoreWorktree(sessionId: string, projectId: string | null) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: GitRestoreRequest) =>
      apiLegacy<{ session: Session; workspace: GitSessionWorkspace }>(
        '/api/sessions/' + encodeURIComponent(sessionId) + '/worktree/restore',
        { method: 'POST', body: { ...body, ...(projectId ? { projectId } : {}) } },
      ),
    onSuccess: () => {
      if (projectId) void client.invalidateQueries({ queryKey: gitKeys.project(projectId) });
    },
  });
}
