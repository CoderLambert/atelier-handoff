/**
 * @file 获取当前会话可用的专家顾问目录（支持项目会话与无项目独立助手）。
 * @implementation 调用 GET /api/advisors，按会话作用域缓存并支持按需禁用查询（如绑定智能体或归档会话）。
 * @updated 2026-12-14T05:20:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { advisorCatalogResponseSchema } from '@shared/advisors';
import { api } from '@/api/client';
import { advisorKeys, type AdvisorCatalogQueryScope } from './keys';

export function fetchAdvisorCatalog(scope: AdvisorCatalogQueryScope) {
  const query = scope.workspaceFree
    ? 'workspaceFree=1'
    : scope.projectId
      ? `projectId=${encodeURIComponent(scope.projectId)}`
      : '';
  return api(`/api/advisors${query ? `?${query}` : ''}`, {
    schema: advisorCatalogResponseSchema,
  });
}

export function useAdvisorCatalog(scope: AdvisorCatalogQueryScope, enabled = true) {
  return useQuery({
    queryKey: advisorKeys.catalog(scope),
    queryFn: () => fetchAdvisorCatalog(scope),
    enabled: enabled && (Boolean(scope.workspaceFree) || Boolean(scope.projectId)),
    staleTime: 30_000,
  });
}
