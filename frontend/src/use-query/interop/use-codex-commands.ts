/**
 * @file 按需获取 Codex 技能。
 * @implementation 按会话隔离目录，仅在输入命令前缀时读取。
 * @updated 2027-01-01T16:31:19+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { codexCatalogSchema } from '@shared/sessions/interop/codex';
import { api } from '@/api/client';

const endpoint = '/api/interop/codex';
export function useCodexCommands(sessionId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['interop', 'codex', sessionId],
    enabled,
    staleTime: 30000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) =>
      api(endpoint + '?sessionId=' + encodeURIComponent(sessionId), {
        schema: codexCatalogSchema,
        signal,
      }),
  });
}
