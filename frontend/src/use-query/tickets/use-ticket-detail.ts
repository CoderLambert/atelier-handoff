/**
 * @file 提供单个项目工单详情的 TanStack Query 查询钩子。
 * @implementation 封装 GET /api/tickets/:id 供详情抽屉实时读取阶段与会话引用。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { queryOptions, useQuery } from '@tanstack/react-query';
import { ticketDetailResponseSchema } from '@shared/tickets/types';
import { api } from '@/api/client';
import { ticketDetailEndpoint, ticketKeys } from './keys';

export const ticketDetailQuery = (id: string) =>
  queryOptions({
    queryKey: ticketKeys.detail(id),
    meta: { refreshOnSseReconnect: true },
    queryFn: ({ signal }) =>
      api(ticketDetailEndpoint(id), { signal, schema: ticketDetailResponseSchema }),
  });

export function useTicketDetail(id?: string) {
  return useQuery({ ...ticketDetailQuery(id ?? ''), enabled: Boolean(id) });
}
