/**
 * @file 写入或更新工作台插件通用 KV 存储（PluginStorage）单条数据。
 * @implementation 调用 PUT /api/plugins/:pluginId/storage/:key 并在成功后失效对应作用域缓存。
 * @updated 2026-12-17T16:50:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { pluginStorageItemSchema, type PluginStorageItem } from '@shared/plugins';
import { api } from '@/api/client';

const singleStorageResponseSchema = z.looseObject({
  item: pluginStorageItemSchema,
});

export async function putPluginStorageItem(
  pluginId: string,
  scope: string,
  key: string,
  value: unknown,
): Promise<PluginStorageItem> {
  const res = await api(
    `/api/plugins/${encodeURIComponent(pluginId)}/storage/${encodeURIComponent(key)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ scope, value }),
      schema: singleStorageResponseSchema,
    },
  );
  return res.item;
}

export function usePutPluginStorage(pluginId: string, scope: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, value }: { key: string; value: unknown }) =>
      putPluginStorageItem(pluginId, scope, key, value),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['plugins', 'storage', pluginId, scope] });
    },
  });
}
