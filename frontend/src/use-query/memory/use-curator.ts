/**
 * @file 按需读取项目知识诊断和 Skill 使用情况。
 * @implementation 显式打开或刷新时才读取，项目切换可取消，关闭后释放来源和正文。
 * @updated 2027-01-01T02:16:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { curatorResponseSchema } from '@/api/curator';
import { memoryKeys } from './keys';

export function useCurator(projectId: string) {
  return useQuery({
    queryKey: memoryKeys.curator(projectId),
    queryFn: ({ signal }) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/memory-curator`, {
        signal,
        schema: curatorResponseSchema,
      }),
    enabled: Boolean(projectId),
    networkMode: 'always',
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
  });
}
