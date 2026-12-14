/**
 * @file 提交会话规划模式的版本化切换。
 * @implementation 在完成后刷新该会话的权威快照，不进行乐观更新。
 * @updated 2026-11-30T03:27:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PlanModeInput, SessionPlanMode } from '@shared/sessions/session-commands';
import { apiLegacy } from '@/api/client';
import { sessionKeys } from './keys';

export function useSetPlanMode(sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: sessionKeys.planMode(sessionId),
    mutationFn: (body: PlanModeInput) =>
      apiLegacy<{ planMode: SessionPlanMode | null }>(
        `/api/sessions/${encodeURIComponent(sessionId)}/commands/plan/mode`,
        {
          method: 'POST',
          body,
        },
      ),
    retry: false,
    onSettled: () =>
      client.invalidateQueries({ queryKey: sessionKeys.snapshot(sessionId), exact: true }),
  });
}
