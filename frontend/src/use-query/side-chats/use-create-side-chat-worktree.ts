/**
 * @file 为已有侧聊申请绑定独立工作树。
 * @implementation 提交校验后的 linked 工作树请求，刷新项目 Git 和子会话快照。
 * @updated 2026-12-14T06:52:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { sessionWorkspaceResponseSchema } from '@/api/session-schemas';
import { developmentCreate, type DevelopmentCreate } from '@shared/git/git-workbench';
import { gitKeys } from '@/use-query/git/keys';
import { sessionKeys } from '@/use-query/sessions/keys';
import { sideChatUrl } from './keys';

export function useCreateSideChatWorktree(parentId: string, childId: string, projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: DevelopmentCreate) =>
      api(`${sideChatUrl(parentId, childId)}/worktree`, {
        method: 'POST',
        body: developmentCreate.parse({ ...body, mode: 'linked' }),
        schema: sessionWorkspaceResponseSchema,
      }),
    onSuccess: async () => {
      void client.invalidateQueries({ queryKey: gitKeys.project(projectId) });
      await client.invalidateQueries({ queryKey: sessionKeys.snapshot(childId) });
    },
  });
}
