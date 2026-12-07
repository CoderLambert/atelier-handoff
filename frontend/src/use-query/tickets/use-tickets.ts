/**
 * @file 提供项目工单列表的 TanStack Query 查询钩子。
 * @implementation 封装 GET /api/tickets，返回工单列表及实时待介入角标计数。
 * @updated 2026-12-07T07:26:00-06:00
 */
import { queryOptions, useQuery } from '@tanstack/react-query';
import type { TicketDetail } from '@shared/tickets/types';
import { api } from '@/api/client';
import { ticketKeys, ticketListEndpoint } from './keys';

export interface TicketListResponse {
  tickets: TicketDetail[];
  needsAttentionCount: number;
}

export interface TicketDetailResponse {
  ticket: TicketDetail;
  needsAttentionCount: number;
}

export const ticketsQuery = (projectId?: string) =>
  queryOptions({
    queryKey: ticketKeys.list(projectId),
    queryFn: ({ signal }) => api<TicketListResponse>(ticketListEndpoint(projectId), { signal }),
  });

export function useTickets(projectId?: string, enabled = true) {
  return useQuery({ ...ticketsQuery(projectId), enabled });
}
