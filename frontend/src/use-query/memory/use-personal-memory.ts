/**
 * @file 读取本机个人偏好和当前项目开关。
 * @implementation 每次打开时按项目加载配置，关闭后释放缓存，编辑期间仅按用户请求重新读取。
 * @updated 2027-01-01T01:20:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { personalMemoryResponseSchema } from '@/api/personal-memory';
import { memoryKeys } from './keys';

export function usePersonalMemory(projectId: string) {
  return useQuery({
    queryKey: memoryKeys.personal(projectId),
    queryFn: ({ signal }) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/personal-memory`, {
        signal,
        schema: personalMemoryResponseSchema,
      }),
    enabled: Boolean(projectId),
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: false,
    gcTime: 0,
  });
}
