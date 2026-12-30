/**
 * @file 应用所选工作树的 Git Hunk 级暂存、取消暂存或丢弃操作。
 * @implementation 通过项目 API 提交单文件 Hunk 补丁，并在完成后刷新文件列表、差异及项目级 Git 查询缓存。
 * @updated 2026-12-29T21:50:00-06:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitFileIndexReceipt, type GitHunkApplyRequest } from '@shared/git/git-workbench';
import { gitKeys, gitTreeUrl } from './keys';

export function useGitHunkOps(projectId: string, treeId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: GitHunkApplyRequest) =>
      await api(gitTreeUrl(projectId, treeId) + '/hunk-apply', {
        method: 'POST',
        body,
        schema: gitFileIndexReceipt,
      }),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: gitKeys.files(projectId, treeId) }),
        client.invalidateQueries({ queryKey: gitKeys.diffs(projectId, treeId) }),
        client.invalidateQueries({ queryKey: gitKeys.project(projectId) }),
      ]);
    },
  });
}
