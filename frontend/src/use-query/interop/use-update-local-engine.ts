/**
 * @file 提交本机引擎的启停和登录动作。
 * @implementation 由运行时决定登录方式，取消过时读取并按返回快照更新本机缓存、刷新绑定能力。
 * @updated 2027-01-01T13:39:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { localEnginesSchema, type LocalAction } from '@shared/sessions/interop/local';
import { api } from '@/api/client';
import { interopKeys } from './keys';

export function useUpdateLocalEngine() {
  const client = useQueryClient();
  return useMutation({
    retry: false,
    mutationKey: interopKeys.local,
    mutationFn: (body: LocalAction) =>
      api('/api/interop/local', { method: 'POST', body, schema: localEnginesSchema }),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: interopKeys.local });
      client.setQueryData(interopKeys.local, data);
      await client.invalidateQueries({ queryKey: interopKeys.scopes });
    },
  });
}
