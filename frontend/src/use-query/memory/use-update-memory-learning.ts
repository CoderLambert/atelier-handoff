/**
 * @file 提交经用户确认的项目学习授权与反馈。
 * @implementation 按提交时的项目和版本校验操作，不自动重试，成功后只更新对应项目快照。
 * @updated 2027-01-01T01:45:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { learningActionSchema, type LearningAction } from '@shared/memory/learning';
import { api } from '@/api/client';
import { learningViewResponseSchema } from '@/api/memory-learning';
import { memoryKeys } from './keys';

export function useUpdateMemoryLearning(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: LearningAction) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/memory-learning`, {
        method: 'PUT',
        body: learningActionSchema.parse(input),
        schema: learningViewResponseSchema,
      }),
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    onSuccess(view) {
      client.setQueryData(memoryKeys.learning(projectId), view);
    },
  });
}
