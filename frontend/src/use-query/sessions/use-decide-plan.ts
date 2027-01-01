/**
 * @file 批准或取消会话中的指定规划版本。
 * @implementation 发出版本绑定的决定，并在失败或成功后重新读取权威快照。写后同步失效完整快照及当前会话的窗口资料。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PlanDecision } from '@shared/sessions/session-commands';
import { api } from '@/api/client';
import { decidePlanResponseSchema } from '@/api/session-schemas';
import { sessionKeys } from './keys';

export function useDecidePlan(sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: sessionKeys.decidePlan(sessionId),
    mutationFn: ({ runId, decision }: { runId: string; decision: PlanDecision }) =>
      api(
        `/api/sessions/${encodeURIComponent(sessionId)}/commands/plan/${encodeURIComponent(runId)}`,
        { method: 'POST', body: decision, schema: decidePlanResponseSchema },
      ),
    retry: false,
    onSettled: () => client.invalidateQueries({ queryKey: sessionKeys.snapshot(sessionId) }),
  });
}
