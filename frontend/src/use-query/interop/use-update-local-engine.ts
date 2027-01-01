/**
 * @file 提交本机引擎的启停和登录动作。
 * @implementation 由运行时决定登录方式，取消过时读取并按返回快照更新本机缓存、刷新绑定能力。
 * @updated 2027-01-01T21:47:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  localEnginesSchema,
  type LocalAction,
  type LocalEngines,
} from '@shared/sessions/interop/local';
import { api } from '@/api/client';
import { interopKeys } from './keys';

export function useUpdateLocalEngine(engine?: LocalAction['engine']) {
  const client = useQueryClient();
  return useMutation({
    retry: false,
    mutationKey: interopKeys.local,
    mutationFn: (body: LocalAction) =>
      api(engine ? '/api/interop/local?engine=' + engine : '/api/interop/local', {
        method: 'POST',
        body,
        schema: localEnginesSchema,
      }),
    onSuccess: async (data, input) => {
      await client.cancelQueries({ queryKey: interopKeys.local });
      client.setQueryData(interopKeys.localEngine(engine), data);
      if (engine) {
        const updated = data.engines.find((item) => item.engine === engine);
        if (updated)
          client.setQueryData<LocalEngines>(
            interopKeys.local,
            (all) =>
              all && {
                engines: all.engines.map((item) => (item.engine === engine ? updated : item)),
              },
          );
      } else {
        for (const item of data.engines) {
          client.setQueryData(interopKeys.localEngine(item.engine), { engines: [item] });
        }
      }
      await client.invalidateQueries({ queryKey: interopKeys.engineScope(input.engine) });
    },
  });
}
