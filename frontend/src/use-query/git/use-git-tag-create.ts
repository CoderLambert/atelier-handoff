/**
 * @file 创建 Git 轻量或附注标签。
 * @implementation 调用 POST .../worktrees/:id/tag-create，并在成功后失效当前项目的 Git 查询缓存。
 * @updated 2026-12-29T21:35:00-06:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import { gitKeys, gitTreeUrl } from './keys';

const gitTagCreateReceipt = z.strictObject({
  created: z.literal(true),
  name: z.string().min(1),
});

export interface GitTagCreateInput {
  name: string;
  target?: string;
  message?: string;
}

export function useGitTagCreate(projectId: string, treeId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: GitTagCreateInput) =>
      await api(`${gitTreeUrl(projectId, treeId)}/tag-create`, {
        method: 'POST',
        body,
        schema: gitTagCreateReceipt,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: gitKeys.project(projectId) });
    },
  });
}
