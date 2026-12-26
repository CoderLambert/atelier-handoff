/**
 * @file 查询指定消息通道的已配对聊天绑定列表。
 * @implementation 复用 /api/channels/bindings 接口，供定时任务表单选择目标 Telegram 聊天。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { queryOptions, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { channelBindingSchema, type ChannelId } from '@shared/channels/channels';
import { api } from '@/api/client';

const channelBindingsResponseSchema = z.object({
  items: z.array(channelBindingSchema),
});

export const channelBindingsQuery = (channel?: ChannelId) =>
  queryOptions({
    queryKey: ['channels', 'bindings', channel ?? 'all'] as const,
    meta: { refreshOnSseReconnect: true },
    queryFn: async ({ signal }) => {
      const url = channel
        ? `/api/channels/bindings?channel=${encodeURIComponent(channel)}`
        : '/api/channels/bindings';
      const result = await api(url, { signal, schema: channelBindingsResponseSchema });
      return result.items;
    },
  });

export function useChannelBindings(channel?: ChannelId, enabled = true) {
  return useQuery({ ...channelBindingsQuery(channel), enabled });
}
