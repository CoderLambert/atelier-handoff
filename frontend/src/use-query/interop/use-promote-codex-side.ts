/**
 * @file 将临时 Codex 旁问转为独立会话。
 * @implementation 等待服务端确认同一会话身份，随后刷新会话详情和列表。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { codexActionResultSchema } from '@shared/sessions/interop/codex';
import { api } from '@/api/client';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';

export function usePromoteCodexSide() {
  const cache = useWorkspaceCache();
  return useMutation({
    mutationFn: async (sessionId: string) => {
      const result = await api('/api/interop/codex', {
        method: 'POST',
        schema: codexActionResultSchema,
        body: { sessionId, action: 'promote-side' },
      });
      if (result.sessionId !== sessionId) throw new Error('invalid_promotion');
      await cache.revalidateSession(sessionId);
      cache.invalidateSessionLists();
      return sessionId;
    },
  });
}
