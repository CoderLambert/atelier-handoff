/**
 * @file 查询应用级 Skill、项目扩展和会话补全目录。
 * @implementation 按范围使用独立缓存键；项目补全目录由服务端返回，并提供加载状态、缓存读取和刷新。
 * @updated 2026-12-14T06:42:00-08:00
 */
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { extensionsResponseSchema, type Extension } from '@shared/extensions/extensions';
import { api } from '@/api/client';
import { endpoint, extensionKeys, extensionPickerKeys, type ExtensionScope } from './keys';
import { invalidateExtensionPickers, pickerCatalogItems } from './picker-cache';

type ExtensionCatalogScope = 'project' | 'picker';

const scopedExtensionsQuery = (scope: ExtensionScope, picker = false) => {
  const projectPicker = scope.type === 'project' && picker;
  return queryOptions({
    queryKey: projectPicker ? extensionPickerKeys.list(scope.projectId) : extensionKeys.list(scope),
    queryFn: async ({ signal }) => {
      const path = endpoint(scope);
      try {
        const result = await api(projectPicker ? `${path}?scope=picker` : path, {
          signal,
          schema: extensionsResponseSchema,
        });
        return result.items;
      } catch (cause) {
        if (cause instanceof z.ZodError) throw new Error('扩展列表响应缺少 items。');
        throw cause;
      }
    },
    staleTime: 30_000,
    enabled: scope.type === 'global' || Boolean(scope.projectId),
  });
};

export const extensionsQuery = (projectId: string, scope: ExtensionCatalogScope = 'project') =>
  scopedExtensionsQuery({ type: 'project', projectId }, scope === 'picker');

export function useScopedExtensions(scope: ExtensionScope) {
  return useQuery(scopedExtensionsQuery(scope));
}

export function useExtensions(projectId?: string, scope?: ExtensionCatalogScope) {
  return useQuery(extensionsQuery(projectId ?? '', scope));
}

export function useFetchFreshExtensions(projectId: string) {
  const client = useQueryClient();
  return () => client.fetchQuery({ ...extensionsQuery(projectId), staleTime: 0 });
}

export function useExtensionPickerCatalog(projectId?: string) {
  const query = useExtensions(projectId, 'picker');
  const client = useQueryClient();
  const catalog = client.getQueryState<Extension[]>(extensionPickerKeys.list(projectId ?? ''));
  const pickerLoading = query.isPending || (query.isFetching && Boolean(catalog?.isInvalidated));
  const items = pickerCatalogItems(projectId, query.data, catalog);
  return {
    query,
    pickerLoading,
    items,
    readCachedItems(id: string) {
      const cached = client.getQueryState<Extension[]>(extensionPickerKeys.list(id));
      return pickerCatalogItems(id, cached?.data, cached);
    },
    invalidate: () => invalidateExtensionPickers(client),
  };
}
