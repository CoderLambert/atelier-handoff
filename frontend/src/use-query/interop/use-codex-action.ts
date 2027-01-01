/**
 * @file 执行 Codex 分支与用量操作。
 * @implementation 问题和旁问标记随分叉原子提交。只回读确认目标、来源与草稿，不补写或重试。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { codexActionResultSchema, type CodexForkInput } from '@shared/sessions/interop/codex';
import { api } from '@/api/client';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';
export function useCodexAction(sessionId: string, projectId: string) {
  const cache = useWorkspaceCache();
  return useMutation({
    mutationKey: ['interop', 'codex', sessionId, 'action'],
    retry: false,
    mutationFn: async (input: Omit<CodexForkInput, 'sessionId'> | { action: 'usage' }) => {
      const result = await api('/api/interop/codex', {
        method: 'POST',
        schema: codexActionResultSchema,
        body: { sessionId, ...input },
      });
      if (input.action === 'usage') {
        if (!result.usage && result.lifetimeTokens === undefined && result.activeDays === undefined)
          throw new Error('usage_unavailable');
        return { kind: 'usage', data: result } as const;
      }
      const id = result.sessionId;
      if (!id || id === sessionId) throw new Error('invalid_fork');
      const { session } = await cache.fetchSessionSnapshot(id, true);
      const origin = session.draft.codexOrigin;
      if (
        session.id !== id ||
        session.projectId !== projectId ||
        session.engine !== 'codex' ||
        session.status !== 'active' ||
        origin?.sessionId !== sessionId ||
        origin.side !== Boolean(input.side) ||
        Boolean(origin.pane) !== Boolean(input.side) ||
        ((!input.side || input.question !== undefined) &&
          session.draft.text !== (input.question ?? ''))
      )
        throw new Error('invalid_fork');
      return { kind: 'fork', id, draft: session.draft } as const;
    },
    onSettled: (_data, _error, input) => {
      if (input.action === 'fork') cache.invalidateSessionLists();
    },
  });
}
