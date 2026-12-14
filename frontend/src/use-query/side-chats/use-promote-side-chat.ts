/**
 * @file 将侧聊转为同 ID 的正式会话。
 * @implementation 从父级侧聊列表移除入口，并刷新正式会话列表和原 ID 的快照。
 * @updated 2026-11-30T00:32+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiLegacy } from '@/api/client';
import { keys } from '@/use-query/workspace/keys';
import type { Session } from '@shared/types';
import { refreshSideChatList, sideChatUrl } from './keys';

export function usePromoteSideChat(parentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (childId: string) =>
      apiLegacy<{ session: Session }>(`${sideChatUrl(parentId, childId)}/promote`, {
        method: 'POST',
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
