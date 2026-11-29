/**
 * @file 提交用户确认的会话删除。
 * @implementation 把弹窗确认的未转正侧聊 ID 集合传给服务端核对。
 * @updated 2026-11-30T00:35+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { sessionDeleteSchema } from '@shared/side-chat';
import { api } from '@/api/client';

export function useDeleteSession() {
  return useMutation({
    mutationFn: ({ id, sideChatIds }: { id: string; sideChatIds: string[] }) =>
      api<{ ok: true }>(`/api/sessions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: sessionDeleteSchema.parse({ sideChatIds }),
      }),
  });
}
