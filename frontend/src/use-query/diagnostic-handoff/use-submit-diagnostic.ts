/**
 * @file 将一次批准的诊断提交给固定会话。
 * @implementation 严格校验输入，复用原生运行与队列回执，仅刷新被提交的会话。
 * @updated 2027-01-01T03:22:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  diagnosticHandoffSchema,
  type DiagnosticHandoff,
} from '@shared/sessions/interop/diagnostic-handoff';
import { api } from '@/api/client';
import { sendSessionMessageResultSchema } from '@/api/session-schemas';
import { sessionKeys } from '@/use-query/sessions/keys';

export function useSubmitDiagnostic() {
  const client = useQueryClient();
  return useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async (input: DiagnosticHandoff) => {
      const body = diagnosticHandoffSchema.parse(input);
      const result = await api('/api/interop/diagnostic-handoff', {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(30000),
        schema: sendSessionMessageResultSchema,
      });
      if (result.run && result.run.sessionId !== body.target.sessionId)
        throw new Error('DIAGNOSTIC_CHANGED');
      return result;
    },
    onSettled: (_response, _error, { target }) => {
      void client.invalidateQueries({
        queryKey: sessionKeys.snapshot(target.sessionId),
        exact: true,
      });
    },
  });
}
