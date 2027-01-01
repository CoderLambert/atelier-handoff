/**
 * @file 发起会话只读规划。
 * @implementation 仅发送规划目标、模型偏好和幂等键；刷新发起会话的快照。写后同步失效完整快照及当前会话的窗口资料。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReasoningEffort } from '@shared/types';
import { api } from '@/api/client';
import { sendSessionMessageResultSchema } from '@/api/session-schemas';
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
      api(`/api/sessions/${encodeURIComponent(sessionId)}/commands/plan`, {
        method: 'POST',
        body,
        schema: sendSessionMessageResultSchema,
      }),
    retry: false,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: sessionKeys.snapshot(sessionId) });
    },
  });
}
