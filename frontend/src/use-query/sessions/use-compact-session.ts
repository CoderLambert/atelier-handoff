/**
 * @file 触发当前会话的原生上下文压缩（/compact）。
 * @implementation 向会话命令路由提交可选压缩焦点与幂等键，并在结束后刷新该会话快照。写后同步失效完整快照及当前会话的窗口资料。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { sendSessionMessageResultSchema } from '@/api/session-schemas';
import { sessionKeys } from './keys';

export type CompactSessionBody = {
  focus?: string;
  idempotencyKey?: string;
};

export function useCompactSession(sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: sessionKeys.compact(sessionId),
    mutationFn: (body: CompactSessionBody = {}) =>
      api(`/api/sessions/${encodeURIComponent(sessionId)}/commands/compact`, {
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
