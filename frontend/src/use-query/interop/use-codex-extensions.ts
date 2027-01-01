/**
 * @file 按需读取当前 Codex 会话的原生扩展清单。
 * @implementation 仅用户点击时发送请求，按会话及信任状态隔离，关闭后取消读取并释放缓存。
 * @updated 2027-01-01T20:27:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { codexActionResultSchema } from '@shared/sessions/interop/codex';
import { api } from '@/api/client';

export function useCodexExtensions(sessionId: string | undefined, trusted: boolean | undefined) {
  return useQuery({
    queryKey: ['interop', 'codex-extensions', sessionId, trusted],
    enabled: false,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    queryFn: async ({ signal }) => {
      if (!sessionId) throw new Error('missing_session');
      const result = await api('/api/interop/codex', {
        method: 'POST',
        schema: codexActionResultSchema,
        body: { action: 'extensions', sessionId },
        signal,
      });
      if (!result.extensions) throw new Error('extensions_unavailable');
      return result.extensions;
    },
  });
}
