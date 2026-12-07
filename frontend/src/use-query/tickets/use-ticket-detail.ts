/**
 * @file 提供单个项目工单详情的 TanStack Query 查询钩子。
 * @implementation 封装 GET /api/tickets/:id 供详情抽屉实时读取阶段与会话引用。
 * @updated 2026-12-07T07:26:00-06:00
 */
import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { ticketDetailEndpoint, ticketKeys } from './keys';
import type { TicketDetailResponse } from './use-tickets';

export const ticketDetailQuery = (id: string) =>
  queryOptions({
    queryKey: ticketKeys.detail(id),
    queryFn: ({ signal }) => api<TicketDetailResponse>(ticketDetailEndpoint(id), { signal }),
  });

export function useTicketDetail(id?: string) {
  return useQuery({ ...ticketDetailQuery(id ?? ''), enabled: Boolean(id) });
}
