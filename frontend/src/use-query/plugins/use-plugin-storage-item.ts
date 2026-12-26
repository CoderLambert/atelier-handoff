/**
 * @file 读取工作台插件通用 KV 存储（PluginStorage）指定作用域下的单个条目。
 * @implementation 通过 GET /api/plugins/:pluginId/storage?scope=...&key=... 精确查询单个键，供沙箱 Bridge 与 React 视图复用。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { pluginStorageItemSchema, type PluginStorageItem } from '@shared/plugins';
import { api } from '@/api/client';
import { pluginKeys } from './keys';
import { pluginStorageScopeForProject } from './use-plugin-storage';

const getStorageResponseSchema = z.looseObject({
  item: pluginStorageItemSchema.nullable().default(null),
});

export async function fetchPluginStorageItem(
  pluginId: string,
  scope: string,
  key: string,
  options?: { signal?: AbortSignal },
): Promise<PluginStorageItem | null> {
  const params = new URLSearchParams({ scope, key });
  const res = await api(
    `/api/plugins/${encodeURIComponent(pluginId)}/storage?${params.toString()}`,
    {
      signal: options?.signal,
      schema: getStorageResponseSchema,
    },
  );
  return res.item;
}

export function usePluginStorageItem(
  pluginId: string,
  key: string,
  projectId?: string | null,
  options?: { enabled?: boolean },
) {
  const scope = pluginStorageScopeForProject(projectId);
  return useQuery({
    queryKey: [...pluginKeys.storage(pluginId, scope), 'item', key] as const,
    meta: { refreshOnSseReconnect: true },
    enabled: Boolean(pluginId) && Boolean(key) && (options?.enabled ?? true),
    queryFn: ({ signal }) => fetchPluginStorageItem(pluginId, scope, key, { signal }),
    staleTime: 10_000,
    retry: false,
  });
}
