/**
 * @file 按需读取项目中可以提升为个人偏好的通用选项。
 * @implementation 只允许手动触发只读 POST，关闭时取消请求并释放项目候选。
 * @updated 2027-01-01T01:20:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { personalPreviewResponseSchema } from '@/api/personal-memory';
import { memoryKeys } from './keys';

export function usePersonalPreview(projectId: string) {
  return useQuery({
    queryKey: memoryKeys.preview(projectId),
    queryFn: ({ signal }) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/personal-memory/preview`, {
        method: 'POST',
        body: {},
        signal,
        schema: personalPreviewResponseSchema,
      }),
    enabled: false,
    retry: false,
    gcTime: 0,
  });
}
