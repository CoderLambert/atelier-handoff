/**
 * @file 提供项目工单列表的 TanStack Query 查询钩子。
 * @implementation 封装 GET /api/tickets，返回工单列表及实时待介入角标计数。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { queryOptions, useQuery } from '@tanstack/react-query';
import { ticketListResponseSchema } from '@shared/tickets/types';
import { api } from '@/api/client';
import { ticketKeys, ticketListEndpoint } from './keys';

export type { TicketDetailResponse, TicketListResponse } from '@shared/tickets/types';

export const ticketsQuery = (projectId?: string) =>
  queryOptions({
    queryKey: ticketKeys.list(projectId),
    meta: { refreshOnSseReconnect: true },
    queryFn: ({ signal }) =>
      api(ticketListEndpoint(projectId), { signal, schema: ticketListResponseSchema }),
  });

export function useTickets(projectId?: string, enabled = true) {
  return useQuery({ ...ticketsQuery(projectId), enabled });
}
