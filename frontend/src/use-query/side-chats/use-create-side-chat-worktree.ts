/**
 * @file 为已有侧聊申请绑定独立工作树。
 * @implementation 提交校验后的 linked 工作树请求，刷新项目 Git 和子会话快照。
 * @updated 2026-11-30T00:32+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiLegacy } from '@/api/client';
import {
  developmentCreate,
  type DevelopmentCreate,
  type GitSessionWorkspace,
} from '@shared/git/git-workbench';
import type { Session } from '@shared/types';
import { gitKeys } from '@/use-query/git/keys';
import { sessionKeys } from '@/use-query/sessions/keys';
import { sideChatUrl } from './keys';

export function useCreateSideChatWorktree(parentId: string, childId: string, projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: DevelopmentCreate) =>
      apiLegacy<{ session: Session; workspace: GitSessionWorkspace }>(
        `${sideChatUrl(parentId, childId)}/worktree`,
        {
          method: 'POST',
          body: developmentCreate.parse({ ...body, mode: 'linked' }),
        },
      ),
    onSuccess: async () => {
      void client.invalidateQueries({ queryKey: gitKeys.project(projectId) });
      await client.invalidateQueries({ queryKey: sessionKeys.snapshot(childId) });
    },
  });
}
