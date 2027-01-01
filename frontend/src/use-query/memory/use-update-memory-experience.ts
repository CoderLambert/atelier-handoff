/**
 * @file 提交经用户确认的项目复盘授权与经验决策。
 * @implementation 按提交时的项目和版本校验操作，不自动重试，成功后只更新对应项目快照。
 * @updated 2027-01-01T01:55:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { experienceActionSchema, type ExperienceAction } from '@shared/memory/experience';
import { api } from '@/api/client';
import { experienceViewResponseSchema } from '@/api/memory-experience';
import { memoryKeys } from './keys';

export function useUpdateMemoryExperience(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ExperienceAction) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/memory-experience`, {
        method: 'PUT',
        body: experienceActionSchema.parse(input),
        schema: experienceViewResponseSchema,
      }),
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    onSuccess(view) {
      client.setQueryData(memoryKeys.experience(projectId), view);
    },
  });
}
