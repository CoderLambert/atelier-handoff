/**
 * @file 提供项目工单状态流转动作的 TanStack Query Mutation 钩子。
 * @implementation 统一封装启动、确认/跳过 Plan、打回修复、验收、回收 Worktree 与取消恢复等动作调用。
 * @updated 2026-12-07T07:26:00-06:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { StartTicketInput, TicketFixInput } from '@shared/tickets/types';
import { api } from '@/api/client';
import { keys } from '@/use-query/workspace/keys';
import { ticketActionEndpoint, ticketKeys } from './keys';
import type { TicketDetailResponse } from './use-tickets';

export type TicketActionName =
  | 'start'
  | 'confirm-plan'
  | 'skip-plan'
  | 'fix'
  | 'accept'
  | 'cleanup-worktree'
  | 'cancel'
  | 'restore';

export function useTicketAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      action,
      payload,
    }: {
      id: string;
      action: TicketActionName;
      payload?: StartTicketInput | TicketFixInput;
    }) =>
      api<TicketDetailResponse>(ticketActionEndpoint(id, action), {
        method: 'POST',
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ticketKeys.all });
      void client.invalidateQueries({ queryKey: keys.bootstrap });
    },
  });
}
