/**
 * @file 提交冲突解决后的文件内容并可选自动暂存。
 * @implementation 通过工作树排他写入接口调用 POST .../worktrees/:id/conflict-resolve，并在成功后刷新文件列表与差异缓存。
 * @updated 2026-12-29T21:20:00-06:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitConflictWriteReceipt, type GitConflictWriteRequest } from '@shared/git/git-workbench';
import { gitKeys, gitTreeUrl } from './keys';

export function useGitConflictResolve(projectId: string, treeId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: GitConflictWriteRequest) =>
      await api(`${gitTreeUrl(projectId, treeId)}/conflict-resolve`, {
        method: 'POST',
        body,
        schema: gitConflictWriteReceipt,
      }),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: gitKeys.files(projectId, treeId) }),
        client.invalidateQueries({ queryKey: gitKeys.diffs(projectId, treeId) }),
      ]);
    },
  });
}
