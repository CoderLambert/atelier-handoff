/**
 * @file 执行 Codex 分支与用量操作。
 * @implementation 禁止自动重试分叉，仅在目标绑定和空草稿确认后写入问题。
 * @updated 2027-01-01T16:31:19+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { codexActionResultSchema } from '@shared/sessions/interop/codex';
import { api } from '@/api/client';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';
import { updateSessionDraft } from '@/use-query/sessions/use-update-session-draft';

const endpoint = '/api/interop/codex';
export function useCodexAction(sessionId: string, projectId: string) {
  const cache = useWorkspaceCache();
  return useMutation({
    mutationKey: ['interop', 'codex', sessionId, 'action'],
    retry: false,
    mutationFn: async ({ action, question }: { action: 'usage' | 'fork'; question?: string }) => {
      const result = await api(endpoint, {
        method: 'POST',
        schema: codexActionResultSchema,
        body: { sessionId, action },
      });
      if (action === 'usage') {
        if (!result.usage) throw new Error('usage_unavailable');
        return { usage: result.usage };
      }
      cache.invalidateSessionLists();
      const id = result.sessionId;
      if (!id || id === sessionId) throw new Error('invalid_fork');
      const { session } = await cache.fetchSessionSnapshot(id);
      if (
        session.id !== id ||
        session.projectId !== projectId ||
        session.engine !== 'codex' ||
        session.status !== 'active'
      )
        throw new Error('invalid_fork');
      if (question) {
        const { draft } = session;
        if (
          draft.text ||
          draft.attachmentIds.length ||
          draft.contextPaths.length ||
          draft.messageQuotes?.length ||
          draft.extensionSelections?.length
        )
          throw new Error('fork_conflict');
        await updateSessionDraft({ sessionId: id, draft: { ...draft, text: question } });
        await cache.revalidateSession(id);
      }
      return { sessionId: id };
    },
  });
}
