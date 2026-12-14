/**
 * @file 批准或取消会话中的指定规划版本。
 * @implementation 发出版本绑定的决定，并在失败或成功后重新读取权威快照。
 * @updated 2026-11-29T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PlanDecision } from '@shared/sessions/session-commands';
import type { SendSessionMessageResult } from '@shared/types';
import { apiLegacy } from '@/api/client';
import { sessionKeys } from './keys';

export function useDecidePlan(sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: sessionKeys.decidePlan(sessionId),
    mutationFn: ({ runId, decision }: { runId: string; decision: PlanDecision }) =>
      apiLegacy<SendSessionMessageResult | { ok: true }>(
        `/api/sessions/${encodeURIComponent(sessionId)}/commands/plan/${encodeURIComponent(runId)}`,
        { method: 'POST', body: decision },
      ),
    retry: false,
    onSettled: () =>
      client.invalidateQueries({ queryKey: sessionKeys.snapshot(sessionId), exact: true }),
  });
}
