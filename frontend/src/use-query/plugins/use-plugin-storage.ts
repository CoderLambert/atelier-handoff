/**
 * @file 读取工作台插件通用 KV 存储（PluginStorage）指定作用域下的条目列表。
 * @implementation 通过 GET /api/plugins/:pluginId/storage 接口按全局或项目作用域查询 JSON 条目，支持前缀过滤与非 React 复用函数导出。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { pluginStorageItemSchema, type PluginStorageItem } from '@shared/plugins';
import { api } from '@/api/client';
import { pluginKeys } from './keys';

const listStorageResponseSchema = z.looseObject({
  items: z.array(pluginStorageItemSchema).default([]),
});

export function pluginStorageScopeForProject(projectId?: string | null): string {
  return projectId ? `project:${projectId}` : 'global';
}

export async function fetchPluginStorageItems(
  pluginId: string,
  scope: string,
  options?: { prefix?: string; signal?: AbortSignal },
): Promise<PluginStorageItem[]> {
  const params = new URLSearchParams({ scope });
  if (options?.prefix) params.set('prefix', options.prefix);
  const res = await api(
    `/api/plugins/${encodeURIComponent(pluginId)}/storage?${params.toString()}`,
    {
      signal: options?.signal,
      schema: listStorageResponseSchema,
    },
  );
  return res.items;
}

export function usePluginStorage(
  pluginId: string,
  projectId?: string | null,
  options?: { prefix?: string; enabled?: boolean },
) {
  const scope = pluginStorageScopeForProject(projectId);
  return useQuery({
    queryKey: pluginKeys.storage(pluginId, scope, options?.prefix),
    meta: { refreshOnSseReconnect: true },
    enabled: Boolean(pluginId) && (options?.enabled ?? true),
    queryFn: ({ signal }) =>
      fetchPluginStorageItems(pluginId, scope, { prefix: options?.prefix, signal }),
    staleTime: 10_000,
    retry: false,
  });
}
