/**
 * @file 删除工作台插件通用 KV 存储（PluginStorage）单条数据。
 * @implementation 调用 DELETE /api/plugins/:pluginId/storage/:key 并在成功后失效对应作用域缓存。
 * @updated 2026-12-17T16:50:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';

const deleteStorageResponseSchema = z.looseObject({
  deleted: z.boolean(),
});

export async function deletePluginStorageItem(
  pluginId: string,
  scope: string,
  key: string,
): Promise<{ deleted: boolean }> {
  const params = new URLSearchParams({ scope });
  return api(
    `/api/plugins/${encodeURIComponent(pluginId)}/storage/${encodeURIComponent(key)}?${params.toString()}`,
    {
      method: 'DELETE',
      schema: deleteStorageResponseSchema,
    },
  );
}

export function useDeletePluginStorage(pluginId: string, scope: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => deletePluginStorageItem(pluginId, scope, key),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['plugins', 'storage', pluginId, scope] });
    },
  });
}
