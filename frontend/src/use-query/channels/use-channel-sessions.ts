/**
 * @file 查询桌面消息通道的当前会话关联。
 * @implementation 校验运行时关联列表并接受 SSE 失效，取消请求时回收 HTTP 读取。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { channelSessionMappingSchema, type ChannelId } from '@shared/channels/channels';
import { api } from '@/api/client';
import { channelKeys } from './keys';

const response = z.object({ items: z.array(channelSessionMappingSchema) });

export function useChannelSessions(channel: ChannelId, enabled: boolean) {
  return useQuery({
    queryKey: channelKeys.sessions(channel),
    meta: { refreshOnSseReconnect: true },
    enabled,
    queryFn: async ({ signal }) =>
      (
        await api(`/api/channels/sessions?channel=${encodeURIComponent(channel)}`, {
          signal,
          schema: response,
        })
      ).items,
  });
}
