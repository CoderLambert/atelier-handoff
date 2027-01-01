/**
 * @file 读取 Orca 官方与社区目录。
 * @implementation 打开市场时按需读取缓存，手动刷新明确请求同步两个来源，关闭时取消在途请求。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { orcaMarketSchema } from '@shared/plugins/orca-market';
import { api } from '@/api/client';
import { pluginKeys } from './keys';

export function useOrcaMarket() {
  const force = useRef(false);
  const query = useQuery({
    queryKey: pluginKeys.orcaMarket,
    queryFn: ({ signal }) => {
      const suffix = force.current ? '?refresh=1' : '';
      force.current = false;
      return api('/api/plugins/orca/catalog' + suffix, { signal, schema: orcaMarketSchema });
    },
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  function refresh() {
    if (query.isFetching) return;
    force.current = true;
    void query.refetch();
  }
  return { ...query, refresh };
}
