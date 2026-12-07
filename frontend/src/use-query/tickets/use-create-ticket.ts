/**
 * @file 提供创建项目工单的 TanStack Query Mutation 钩子。
 * @implementation 提交 POST /api/tickets 并在成功后失效工单列表与 bootstrap 角标缓存。
 * @updated 2026-12-07T07:26:00-06:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CreateTicketInput } from '@shared/tickets/types';
import { api } from '@/api/client';
import { keys } from '@/use-query/workspace/keys';
import { ticketKeys, ticketListEndpoint } from './keys';
import type { TicketDetailResponse } from './use-tickets';

export function useCreateTicket() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTicketInput) =>
      api<TicketDetailResponse>(ticketListEndpoint(), {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ticketKeys.all });
      void client.invalidateQueries({ queryKey: keys.bootstrap });
    },
  });
}
