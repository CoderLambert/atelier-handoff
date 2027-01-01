/**
 * @file 按需静态分析 Orca 插件的 GitHub 来源。
 * @implementation 按输入地址隔离结果并传递取消信号，用户可重试失败请求。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { orcaReportSchema } from '@shared/plugins/orca-market';
import { api } from '@/api/client';
import { pluginKeys } from './keys';
export function useOrcaAnalysis(url: string) {
  return useQuery({
    queryKey: pluginKeys.orcaAnalysis(url),
    enabled: Boolean(url),
    queryFn: ({ signal }) =>
      api('/api/plugins/orca/analyze', {
        method: 'POST',
        body: { url },
        signal,
        schema: orcaReportSchema,
      }),
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
}
