/**
 * @file 定义侧聊查询的缓存和传输契约。
 * @implementation 按父会话建立键与编码后的 URL，校验列表和操作回执，更新后再向服务器复核。
 * @updated 2026-11-30T00:32+08:00
 */
import type { QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { sideChatModeSchema, type SideChatInfo } from '@shared/side-chat';

export const sideChatKeys = {
  all: ['side-chats'] as const,
  list: (parentId?: string) => ['side-chats', parentId] as const,
};

export function sideChatUrl(parentId: string, childId?: string) {
  const parent = `/api/sessions/${encodeURIComponent(parentId)}/side-chats`;
  return childId ? `${parent}/${encodeURIComponent(childId)}` : parent;
}

const sideChatSchema = z.object({
  sessionId: z.uuid(),
  parentSessionId: z.uuid(),
  projectId: z.string(),
  title: z.string(),
  mode: sideChatModeSchema,
  createdAt: z.string(),
  anchorMessageId: z.uuid().nullable(),
  contextState: z.enum(['none', 'ready', 'limited']),
}) satisfies z.ZodType<SideChatInfo>;
export const sideChatListSchema = z.object({ threads: z.array(sideChatSchema) });
export const sideChatReceiptSchema = z.object({ thread: sideChatSchema });

export function refreshSideChatList(
  client: QueryClient,
  parentId: string,
  mutation: (threads: SideChatInfo[]) => SideChatInfo[],
) {
  const queryKey = sideChatKeys.list(parentId);
  client.setQueryData<{ threads: SideChatInfo[] }>(
    queryKey,
    (previous) => previous && { threads: mutation(previous.threads) },
  );
  void client.invalidateQueries({ queryKey });
}
