/**
 * @file 将侧聊转为同 ID 的正式会话。
 * @implementation 从父级侧聊列表移除入口，并刷新正式会话列表和原 ID 的快照。
 * @updated 2026-12-14T06:52:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { sessionResponseSchema } from '@/api/session-schemas';
import { keys } from '@/use-query/workspace/keys';
import { refreshSideChatList, sideChatUrl } from './keys';

export function usePromoteSideChat(parentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (childId: string) =>
      api(`${sideChatUrl(parentId, childId)}/promote`, {
        method: 'POST',
        schema: sessionResponseSchema,
      }),
    onSuccess: async ({ session }) => {
      refreshSideChatList(client, parentId, (threads) =>
        threads.filter((item) => item.sessionId !== session.id),
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.bootstrap }),
        client.invalidateQueries({ queryKey: keys.sessions }),
        client.invalidateQueries({ queryKey: keys.snapshot(session.id) }),
      ]);
    },
  });
}
