/**
 * @file 查询终端快捷命令与脚本库列表。
 * @implementation 对接 GET /api/terminals/quick-commands 并用 shared Zod schema 校验返回。
 * @updated 2026-12-25T20:48:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { quickCommandsListResponseSchema } from '@shared/terminal/quick-commands';
import { api } from '@/api/client';
import { terminalKeys } from './keys';

function buildQuickCommandsQueryUrl(projectId: string | null): string {
  if (!projectId) return '/api/terminals/quick-commands';
  return `/api/terminals/quick-commands?projectId=${encodeURIComponent(projectId)}`;
}

export function useQuickCommands(projectId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: terminalKeys.quickCommands(projectId),
    queryFn: async ({ signal }) =>
      await api(buildQuickCommandsQueryUrl(projectId), {
        signal,
        schema: quickCommandsListResponseSchema,
      }),
    enabled,
    staleTime: 10_000,
    retry: false,
  });
}
