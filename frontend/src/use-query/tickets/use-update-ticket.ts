/**
 * @file 提供更新项目工单元数据的 TanStack Query Mutation 钩子。
 * @implementation 提交 PATCH /api/tickets/:id 并在成功后失效工单缓存。
 * @updated 2026-12-07T07:26:00-06:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UpdateTicketInput } from '@shared/tickets/types';
import { api } from '@/api/client';
import { keys } from '@/use-query/workspace/keys';
import { ticketDetailEndpoint, ticketKeys } from './keys';
import type { TicketDetailResponse } from './use-tickets';

export function useUpdateTicket() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTicketInput }) =>
      api<TicketDetailResponse>(ticketDetailEndpoint(id), {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ticketKeys.all });
      void client.invalidateQueries({ queryKey: keys.bootstrap });
    },
  });
}
