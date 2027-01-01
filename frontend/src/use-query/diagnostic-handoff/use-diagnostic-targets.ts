/**
 * @file 读取诊断投递目标和可新建会话的引擎。
 * @implementation 按命令捕获的会话探测一次，避免焦点切换重新探测或改变确认目标。
 * @updated 2027-01-01T03:22:00+08:00
 */
import { queryOptions, useQuery } from '@tanstack/react-query';
import { interopEnginesSchema } from '@shared/sessions/interop/http';
import { api } from '@/api/client';
import { handoffKeys } from './keys';

export function diagnosticTargets(event: string, projectId: string, sessionId?: string) {
  return queryOptions({
    queryKey: handoffKeys.targets(event, projectId, sessionId),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ projectId, ...(sessionId && { sessionId }) });
      const data = await api('/api/interop/engines?' + params, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        schema: interopEnginesSchema,
      });
      if (
        data.target?.sessionId !== sessionId ||
        (data.target && data.target.scope.projectId !== projectId)
      )
        throw new Error('DIAGNOSTIC_CHANGED');
      return data;
    },
  });
}
export function useDiagnosticTargets(event: string, projectId: string, sessionId?: string) {
  return useQuery(diagnosticTargets(event, projectId, sessionId));
}
