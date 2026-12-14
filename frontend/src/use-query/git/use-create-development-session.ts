/**
 * @file 创建预览已核对的开发会话。
 * @implementation 提交原请求与预期 SHA，创建成功后刷新对应 Git 项目。
 * @updated 2026-12-14T06:52:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { sessionWorkspaceResponseSchema } from '@/api/session-schemas';
import type { DevelopmentCreate } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

export function useCreateDevelopmentSession(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: DevelopmentCreate) =>
      api(gitUrl(projectId) + '/sessions', {
        method: 'POST',
        body,
        schema: sessionWorkspaceResponseSchema,
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: gitKeys.project(projectId) });
    },
  });
}
