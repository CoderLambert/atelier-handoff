/**
 * @file 提交已确认的个人偏好和项目开关。
 * @implementation 仅发送双版本与确认的封闭选项，不自动重试冲突，成功后更新对应项目缓存。
 * @updated 2027-01-01T01:20:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { savePersonalMemorySchema, type SavePersonalMemory } from '@shared/memory/personal';
import { api } from '@/api/client';
import { personalMemoryResponseSchema } from '@/api/personal-memory';
import { memoryKeys } from './keys';

export function useSavePersonalMemory(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SavePersonalMemory) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/personal-memory`, {
        method: 'PUT',
        body: savePersonalMemorySchema.parse(input),
        schema: personalMemoryResponseSchema,
      }),
    retry: false,
    gcTime: 0,
    onSuccess(data) {
      client.setQueryData(memoryKeys.personal(projectId), data);
    },
  });
}
