/**
 * @file 查询指定应用级或项目范围的公开扩展预览。
 * @implementation 按范围与来源输入缓存预览，并将查询取消传给 HTTP。
 * @updated 2026-12-14T06:42:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import {
  publicExtensionPreviewResponseSchema,
  type PublicPreviewInput,
} from '@shared/extensions/public-extensions';
import { endpoint, extensionKeys, type ExtensionScope } from './keys';

export function usePublicExtensionPreview(scope: ExtensionScope, input: PublicPreviewInput) {
  return useQuery({
    queryKey: extensionKeys.publicPreview(scope, input),
    queryFn: async ({ signal }) => {
      try {
        const result = await api(endpoint(scope, 'public-preview'), {
          method: 'POST',
          body: input,
          signal,
          schema: publicExtensionPreviewResponseSchema,
        });
        return result.items;
      } catch (cause) {
        if (cause instanceof z.ZodError) throw new Error('公开来源响应缺少 items。');
        throw cause;
      }
    },
    enabled: Boolean(input.source) && (scope.type === 'global' || Boolean(scope.projectId)),
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}
