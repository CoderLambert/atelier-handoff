/**
 * @file 创建关联主会话的侧聊。
 * @implementation 提交验证后的幂等输入，按同一子会话 ID 更新父级列表。
 * @updated 2026-11-30T00:32+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { createSideChatSchema } from '@shared/sessions/side-chat';
import type { z } from 'zod';
import { refreshSideChatList, sideChatReceiptSchema, sideChatUrl } from './keys';

export type CreateSideChatInput = z.input<typeof createSideChatSchema>;

export function useCreateSideChat(parentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateSideChatInput) =>
      sideChatReceiptSchema.parse(
        await api(sideChatUrl(parentId), {
          method: 'POST',
          body: createSideChatSchema.parse(input),
        }),
      ),
    onSuccess: ({ thread }) =>
      refreshSideChatList(
        client,
        parentId,
        (threads) => [thread, ...threads.filter((item) => item.sessionId !== thread.sessionId)],
        thread.projectId,
      ),
  });
}
