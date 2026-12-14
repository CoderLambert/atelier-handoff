/**
 * @file 提交项目目录绑定请求。
 * @implementation 通过 useMutation 提交目录路径，成功后更新项目启动快照。
 * @updated 2026-12-14T06:05:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { projectResponseSchema } from '@/api/schemas';
import { api } from '@/api/client';
import { projectKeys } from './keys';

export function useBindProject() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: projectKeys.bind,
    retry: false,
    mutationFn: ({
      signal,
      ...input
    }: {
      path: string;
      requireGit?: boolean;
      signal?: AbortSignal;
    }) =>
      api('/api/projects', {
        method: 'POST',
        body: input,
        signal,
        schema: projectResponseSchema,
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['bootstrap'] });
    },
  });
}
