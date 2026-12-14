/**
 * @file 提交会话规划模式的版本化切换。
 * @implementation 在完成后刷新该会话的权威快照，不进行乐观更新。
 * @updated 2026-12-14T05:25:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  sessionPlanModeSchema,
  type PlanModeInput,
} from '@shared/sessions/session-commands';
import { api } from '@/api/client';
import { sessionKeys } from './keys';

const setPlanModeResponseSchema = z.object({
  planMode: sessionPlanModeSchema.nullable(),
});

export function useSetPlanMode(sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: sessionKeys.planMode(sessionId),
    mutationFn: (body: PlanModeInput) =>
      api(`/api/sessions/${encodeURIComponent(sessionId)}/commands/plan/mode`, {
        method: 'POST',
        body,
        schema: setPlanModeResponseSchema,
      }),
    retry: false,
    onSettled: () =>
      client.invalidateQueries({ queryKey: sessionKeys.snapshot(sessionId), exact: true }),
  });
}
