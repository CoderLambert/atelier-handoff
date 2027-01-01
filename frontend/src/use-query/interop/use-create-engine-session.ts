/**
 * @file 按已审阅的引擎和模型创建会话。
 * @implementation 以独立幂等键提交后核对目标及回读的绑定，刷新会话列表。
 * @updated 2027-01-01T09:44:43+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { interopCreatedSchema, type InteropCreate } from '@shared/sessions/interop/http';
import { api } from '@/api/client';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';

export function useCreateEngineSession() {
  const cache = useWorkspaceCache();
  return useMutation({
    retry: false,
    mutationFn: async (body: InteropCreate & { draftId: string; model: string }) => {
      const { target } = await api('/api/interop/sessions', {
        method: 'POST',
        body,
        schema: interopCreatedSchema,
      });
      cache.invalidateSessionLists();
      if (
        target.engine !== body.engine ||
        target.sessionId !== body.draftId ||
        target.scope.projectId !== body.projectId ||
        target.scope.worktreeId
      )
        throw new Error('ENGINE_SCOPE_CHANGED');
      const { session } = await cache.fetchSessionSnapshot(target.sessionId);
      if (
        session.id !== target.sessionId ||
        session.projectId !== body.projectId ||
        (session.engine ?? 'claude') !== target.engine ||
        session.status !== 'active' ||
        session.draft.model !== body.model
      )
        throw new Error('ENGINE_SCOPE_CHANGED');
      return session;
    },
  });
}
