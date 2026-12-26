/**
 * @file 查询指定主会话的侧聊列表。
 * @implementation 未选父会话时不发送请求，按父 ID 缓存并解析服务端回执。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { sideChatKeys, sideChatListSchema, sideChatUrl } from './keys';

export function listSideChatsOptions(parentId?: string, projectId?: string) {
  return queryOptions({
    queryKey: sideChatKeys.list(parentId, projectId),
    meta: { refreshOnSseReconnect: true },
    enabled: Boolean(parentId),
    queryFn: async ({ signal }) =>
      parentId
        ? sideChatListSchema.parse(
            await api(
              `${sideChatUrl(parentId)}${projectId ? `?${new URLSearchParams({ projectId })}` : ''}`,
              { signal },
            ),
          )
        : { threads: [] },
  });
}

export function useListSideChats(parentId?: string, projectId?: string) {
  return useQuery(listSideChatsOptions(parentId, projectId));
}
