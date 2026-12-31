/**
 * @file 按需读取当前项目的学习授权、建议和已确认偏好。
 * @implementation 仅在打开和主动刷新时读取，关闭后释放缓存，禁止聚焦、重连和轮询刷新。
 * @updated 2027-01-01T01:45:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { learningViewResponseSchema } from '@/api/memory-learning';
import { memoryKeys } from './keys';

export function useMemoryLearning(projectId: string) {
  return useQuery({
    queryKey: memoryKeys.learning(projectId),
    queryFn: ({ signal }) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/memory-learning`, {
        signal,
        schema: learningViewResponseSchema,
      }),
    enabled: Boolean(projectId),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
  });
}
