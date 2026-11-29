/**
 * @file 删除侧聊与该会话的本地草稿。
 * @implementation 封装草稿删除和服务端操作，成功后移除子会话快照并刷新父级列表。
 * @updated 2026-11-30T00:32+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { deleteDraft } from '@/app/drafts';
import { sessionKeys } from '@/use-query/sessions/keys';
import { refreshSideChatList, sideChatUrl } from './keys';

export function useDeleteSideChat(parentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (childId: string) =>
      deleteDraft(childId, () =>
        api<{ ok: true }>(sideChatUrl(parentId, childId), { method: 'DELETE' }),
      ),
    onSuccess: (_, childId) => {
      refreshSideChatList(client, parentId, (threads) =>
        threads.filter((item) => item.sessionId !== childId),
      );
      client.removeQueries({ queryKey: sessionKeys.snapshot(childId), exact: true });
    },
  });
}
