/**
 * @file 按需读取当前项目的任务经验、证据状态和复盘开关。
 * @implementation 仅在打开和主动刷新时读取，关闭后释放缓存，禁止聚焦、重连和轮询刷新。
 * @updated 2027-01-01T01:55:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { experienceViewResponseSchema } from '@/api/memory-experience';
import { memoryKeys } from './keys';

export function useMemoryExperience(projectId: string) {
  return useQuery({
    queryKey: memoryKeys.experience(projectId),
    queryFn: ({ signal }) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/memory-experience`, {
        signal,
        schema: experienceViewResponseSchema,
      }),
    enabled: Boolean(projectId),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
  });
}
