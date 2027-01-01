/**
 * @file 查询指定项目或会话的引擎与模型能力。
 * @implementation 按目标引擎缓存能力，手动复查与正在进行的请求合并。
 * @updated 2027-01-01T21:32:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { interopEnginesSchema, type InteropEngine } from '@shared/sessions/interop/http';
import { api } from '@/api/client';
import { interopKeys } from './keys';

export function useEngines(
  projectId: string,
  sessionId: string | undefined,
  enabled: boolean,
  engine: InteropEngine['engine'],
) {
  const search = new URLSearchParams({ projectId, engine });
  if (sessionId) search.set('sessionId', sessionId);
  return useQuery({
    queryKey: interopKeys.engines(projectId, sessionId, engine),
    enabled: enabled && Boolean(projectId),
    queryFn: ({ signal }) =>
      api('/api/interop/engines?' + search.toString(), { signal, schema: interopEnginesSchema }),
    staleTime: 60000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
