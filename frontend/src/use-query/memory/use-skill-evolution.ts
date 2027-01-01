/**
 * @file 按需读取技能提炼建议和版本历史。
 * @implementation 按项目与语言分离可取消快照，不自动刷新正在审核的内容。
 * @updated 2027-01-01T02:05:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { skillEvolutionResponseSchema } from '@/api/skill-evolution';
import { memoryKeys } from './keys';

export function useSkillEvolution(projectId: string, locale: 'zh' | 'en') {
  return useQuery({
    queryKey: memoryKeys.skills(projectId, locale),
    queryFn: ({ signal }) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/memory-skills?locale=${locale}`, {
        signal,
        schema: skillEvolutionResponseSchema,
      }),
    enabled: Boolean(projectId),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
