/**
 * @file 读取当前运行时的终端能力。
 * @implementation 复用 bootstrap.terminalCapabilities 作初值，仅在终端激活态启用轮询以发现运行时代次变化，停用或未打开时零轮询。
 * @updated 2026-12-17T14:05:00+08:00
 */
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

  return useQuery({
    queryKey: terminalKeys.capabilities,
    queryFn: async ({ signal }) =>
      terminalCapabilitiesSchema.parse(await api('/api/terminals/capabilities', { signal })),
    initialData: bootstrapCapabilities,
    initialDataUpdatedAt: bootstrapCapabilities ? bootstrapUpdatedAt : undefined,
    enabled: poll,
    staleTime: 10_000,
    refetchInterval: poll ? 15_000 : false,
    retry: false,
  });
}
