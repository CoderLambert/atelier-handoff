/**
 * @file 删除指定的 Git 本地标签。
 * @implementation 调用 POST .../worktrees/:id/tag-delete，并在成功后失效当前项目的 Git 查询缓存。
 * @updated 2026-12-29T21:35:00-06:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import { gitKeys, gitTreeUrl } from './keys';

const gitTagDeleteReceipt = z.strictObject({
  deleted: z.literal(true),
  name: z.string().min(1),
});

export interface GitTagDeleteInput {
  name: string;
}

export function useGitTagDelete(projectId: string, treeId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: GitTagDeleteInput) =>
      await api(`${gitTreeUrl(projectId, treeId)}/tag-delete`, {
        method: 'POST',
        body,
        schema: gitTagDeleteReceipt,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: gitKeys.project(projectId) });
    },
  });
}
