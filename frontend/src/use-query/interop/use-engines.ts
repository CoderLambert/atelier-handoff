/**
 * @file 查询指定项目或会话的引擎与模型能力。
 * @implementation 仅显式启用时探测，不随聚焦、重连或轮询启动 CLI。
 * @updated 2027-01-01T09:44:43+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { interopEnginesSchema } from '@shared/sessions/interop/http';
import { api } from '@/api/client';
import { interopKeys } from './keys';

export function useEngines(projectId: string, sessionId: string | undefined, enabled: boolean) {
  const search = new URLSearchParams({ projectId });
  if (sessionId) search.set('sessionId', sessionId);
  return useQuery({
    queryKey: interopKeys.engines(projectId, sessionId),
    enabled: enabled && Boolean(projectId),
    queryFn: ({ signal }) =>
      api('/api/interop/engines?' + search.toString(), { signal, schema: interopEnginesSchema }),
    staleTime: 60000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
