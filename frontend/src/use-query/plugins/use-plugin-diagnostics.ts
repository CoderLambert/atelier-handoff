/**
 * @file 读取外部插件后端 Worker 的只读运行态诊断快照（调用数、错误数、P95 延迟、崩溃计数）。
 * @implementation 通过 GET /api/plugins/diagnostics 拉取内存快照并在边界使用 Zod 校验，供插件设置面板展示。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { pluginDiagnosticsResponseSchema, type PluginDiagnosticsResponse } from '@shared/plugins';
import { api } from '@/api/client';
import { pluginKeys } from './keys';

export function usePluginDiagnostics(enabled = true) {
  return useQuery<PluginDiagnosticsResponse>({
    queryKey: pluginKeys.diagnostics,
    meta: { refreshOnSseReconnect: true },
    queryFn: async ({ signal }) =>
      await api('/api/plugins/diagnostics', { signal, schema: pluginDiagnosticsResponseSchema }),
    enabled,
    staleTime: 10_000,
    retry: false,
  });
}
