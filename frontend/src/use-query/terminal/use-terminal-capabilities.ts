/**
 * @file 读取当前运行时的终端能力。
 * @implementation 复用 bootstrap.terminalCapabilities 作初值并在后端重启刷新 bootstrap 时同步更新 runtimeId，仅在终端面板实际可见激活态启用轮询。
 * @updated 2026-12-17T15:10:00+08:00
 */
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { terminalCapabilitiesSchema } from '@shared/terminal';
import { api } from '@/api/client';
import type { Bootstrap } from '@/api/types';
import { keys } from '../workspace/keys';
import { terminalKeys } from './keys';

export interface UseTerminalCapabilitiesOptions {
  poll?: boolean;
}

export function useTerminalCapabilities(options: UseTerminalCapabilitiesOptions = {}) {
  const { poll = true } = options;
  const queryClient = useQueryClient();
  const bootstrapCapabilities = queryClient.getQueryData<Bootstrap>(
    keys.bootstrap,
  )?.terminalCapabilities;
  const bootstrapUpdatedAt = queryClient.getQueryState(keys.bootstrap)?.dataUpdatedAt;

  const query = useQuery({
    queryKey: terminalKeys.capabilities,
    queryFn: async ({ signal }) =>
      await api('/api/terminals/capabilities', { signal, schema: terminalCapabilitiesSchema }),
    initialData: bootstrapCapabilities,
    initialDataUpdatedAt: bootstrapCapabilities ? bootstrapUpdatedAt : undefined,
    enabled: poll,
    staleTime: 10_000,
    refetchInterval: poll ? 15_000 : false,
    retry: false,
  });

  useEffect(() => {
    if (!bootstrapCapabilities) return;
    if (query.data?.runtimeId === bootstrapCapabilities.runtimeId) return;
    if (query.data && (bootstrapUpdatedAt ?? 0) <= query.dataUpdatedAt) return;
    queryClient.setQueryData(terminalKeys.capabilities, bootstrapCapabilities);
  }, [bootstrapCapabilities, bootstrapUpdatedAt, query.data, query.dataUpdatedAt, queryClient]);

  return query;
}
