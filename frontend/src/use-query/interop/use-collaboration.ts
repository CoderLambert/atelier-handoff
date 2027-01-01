/**
 * @file 查询当前父会话可委派目标、进度和回信。
 * @implementation 仅在协作视图挂载时刷新，关闭后释放缓存和轮询。
 * @updated 2027-01-01T09:44:43+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { collaborationViewSchema } from '@shared/sessions/interop/collaboration';
import { api } from '@/api/client';
import { interopKeys } from './keys';

export function useCollaboration(projectId: string, sessionId: string) {
  return useQuery({
    queryKey: interopKeys.collaboration(projectId, sessionId),
    queryFn: ({ signal }) =>
      api(
        '/api/interop/collaboration?' + new URLSearchParams({ projectId, sessionId }).toString(),
        { signal, schema: collaborationViewSchema },
      ),
    retry: false,
    gcTime: 0,
    refetchInterval: ({ state }) => (state.data?.available && !state.error ? 3000 : false),
  });
}
