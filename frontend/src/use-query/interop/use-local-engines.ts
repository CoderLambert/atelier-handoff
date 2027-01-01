/**
 * @file 查询本机引擎的安装、登录与启用状态。
 * @implementation 仅在设置或修复面板挂载时读取，手动复查后同步项目和会话能力。
 * @updated 2027-01-01T13:39:00+08:00
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { localEnginesSchema } from '@shared/sessions/interop/local';
import { api } from '@/api/client';
import { interopKeys } from './keys';

export function useLocalEngines() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: interopKeys.local,
    queryFn: ({ signal }) => api('/api/interop/local', { signal, schema: localEnginesSchema }),
    staleTime: 30000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return {
    ...query,
    async recheck() {
      await query.refetch();
      await client.invalidateQueries({ queryKey: interopKeys.scopes });
    },
  };
}
