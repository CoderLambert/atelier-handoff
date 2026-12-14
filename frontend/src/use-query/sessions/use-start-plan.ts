/**
 * @file 发起会话只读规划。
 * @implementation 仅发送规划目标、模型偏好和幂等键；刷新发起会话的快照。
 * @updated 2026-11-29T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReasoningEffort, SendSessionMessageResult } from '@shared/types';
import { apiLegacy } from '@/api/client';
import { sessionKeys } from './keys';

export type StartPlanBody = {
  text: string;
  model?: string;
  effort?: ReasoningEffort;
  idempotencyKey: string;
};

export function useStartPlan(sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: sessionKeys.startPlan(sessionId),
    mutationFn: (body: StartPlanBody) =>
      apiLegacy<SendSessionMessageResult>(
        `/api/sessions/${encodeURIComponent(sessionId)}/commands/plan`,
        {
          method: 'POST',
          body,
        },
      ),
    retry: false,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: sessionKeys.snapshot(sessionId), exact: true });
    },
  });
}
