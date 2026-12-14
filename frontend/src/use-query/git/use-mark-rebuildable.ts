/**
 * @file 保存可重建忽略路径的选择。
 * @implementation 逐路径更改关联工作树的回收记录，刷新该目录的状态。
 * @updated 2026-11-24T03:36:56+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import { gitKeys, gitTreeUrl } from './keys';

const rebuildableResponseSchema = z.object({ rebuildable: z.array(z.string()) });

export function useMarkRebuildable(projectId: string, treeId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { path: string; rebuildable: boolean }) =>
      api(gitTreeUrl(projectId, treeId) + '/cache', {
        method: 'POST',
        body,
        schema: rebuildableResponseSchema,
      }),
    onSuccess: (saved) => {
      client.setQueryData(
        gitKeys.files(projectId, treeId),
        (previous: import('@shared/git/git-workbench').GitFileStatus | undefined) =>
          previous && { ...previous, rebuildable: saved.rebuildable },
      );
    },
  });
}
