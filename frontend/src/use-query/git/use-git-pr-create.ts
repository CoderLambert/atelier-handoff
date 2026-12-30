/**
 * @file 通过本地 gh CLI 为当前工作树创建 Pull Request。
 * @implementation 调用 POST .../worktrees/:id/pr-create，并在成功后刷新当前项目的 Git 与 PR 状态缓存。
 * @updated 2026-12-29T21:20:00-06:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitPrCreateResponse, type GitPrCreateRequest } from '@shared/git/git-workbench';
import { gitKeys, gitTreeUrl } from './keys';

export function useGitPrCreate(projectId: string, treeId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: GitPrCreateRequest) =>
      await api(`${gitTreeUrl(projectId, treeId)}/pr-create`, {
        method: 'POST',
        body,
        schema: gitPrCreateResponse,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: gitKeys.project(projectId) });
    },
  });
}
