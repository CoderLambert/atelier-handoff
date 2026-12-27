/**
 * @file 读取指定项目的可选活动会话。
 * @implementation 通过项目引用接口分页查询，以项目为缓存键并向每一页传递取消信号。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import { channelKeys } from './keys';

const pageSchema = z.object({
  items: z.array(
    z.object({
      id: z.string().min(1),
      title: z.string(),
      agentRevisionId: z.string().optional(),
    }),
  ),
  nextOffset: z.number().int().nonnegative().nullable(),
});

export function useChannelProjectSessions(projectId: string | null) {
  return useQuery({
    queryKey: channelKeys.projectSessionChoices(projectId),
    meta: { refreshOnSseReconnect: true },
    enabled: projectId !== null,
    queryFn: async ({ signal }) => {
      if (projectId === null) return [];
      const items: z.infer<typeof pageSchema>['items'] = [];
      for (let offset = 0; ;) {
        const query = new URLSearchParams({ projectId, offset: String(offset), limit: '500' });
        const page = await api(`/api/sessions?${query}`, { signal, schema: pageSchema });
        items.push(...page.items);
        if (page.nextOffset === null) return items;
        if (page.nextOffset <= offset) throw new Error('Invalid next session page offset.');
        offset = page.nextOffset;
      }
    },
  });
}
