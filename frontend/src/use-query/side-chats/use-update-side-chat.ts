/**
 * @file 切换侧聊的讨论或项目执行模式。
 * @implementation 校验变更与回执，用同一子会话 ID 刷新父级列表。
 * @updated 2026-11-30T00:32+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { updateSideChatSchema, type SideChatMode } from '@shared/sessions/side-chat';
import { refreshSideChatList, sideChatReceiptSchema, sideChatUrl } from './keys';

export function useUpdateSideChat(parentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ childId, mode }: { childId: string; mode: SideChatMode }) =>
      sideChatReceiptSchema.parse(
        await api(sideChatUrl(parentId, childId), {
          method: 'PATCH',
          body: updateSideChatSchema.parse({ mode }),
        }),
      ),
    onSuccess: ({ thread }) =>
      refreshSideChatList(
        client,
        parentId,
        (threads) => threads.map((item) => (item.sessionId === thread.sessionId ? thread : item)),
        thread.projectId,
      ),
  });
}
