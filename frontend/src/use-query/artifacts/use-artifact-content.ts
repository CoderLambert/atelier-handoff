/**
 * @file 查询交付物的预览内容。
 * @implementation 按交付物 ID 请求内容与元数据，传递取消信号并保留显式重试。
 * @updated 2026-11-20T11:00:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { artifactSchema } from '@shared/types';
import { api } from '@/api/client';
import { artifactKeys } from './keys';

const artifactContentSchema = z.object({
  artifact: artifactSchema,
  text: z.string(),
  previewable: z.boolean(),
  previewKind: z.enum(['html', 'text']),
});
export function useArtifactContent(id: string) {
  return useQuery({
    queryKey: artifactKeys.content(id),
    queryFn: ({ signal }) =>
      api(`/api/artifacts/${encodeURIComponent(id)}/content`, {
        signal,
        schema: artifactContentSchema,
      }),
    retry: false,
  });
}
