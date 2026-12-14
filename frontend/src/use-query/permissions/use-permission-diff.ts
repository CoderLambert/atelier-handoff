/**
 * @file 获取单次审批的差异或精确操作预览。
 * @implementation 以审批身份和版本隔离预览缓存，使用与完整审批一致的字段校验响应。
 * @updated 2026-12-14T05:25:00-08:00
 */
import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { permissionKeys, type PermissionIdentity } from './keys';
import { permissionSchema } from './use-permission';

const permissionDiffSchema = permissionSchema.pick({
  diff: true,
  before: true,
  after: true,
  path: true,
  kind: true,
  version: true,
});

export const permissionDiffQuery = (identity: PermissionIdentity) =>
  queryOptions({
    queryKey: permissionKeys.diff(identity),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }) =>
      api(`/api/permissions/${encodeURIComponent(identity.id)}/diff`, {
        signal,
        schema: permissionDiffSchema,
      }),
  });

export function usePermissionDiff(identity: PermissionIdentity) {
  return useQuery(permissionDiffQuery(identity));
}
