/**
 * @file 创建并核实用户确认的诊断接收会话。
 * @implementation 复用同一草稿编号，核对新会话项目、模型、引擎及代次后才允许发送。
 * @updated 2027-01-01T03:22:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { interopCreatedSchema, type InteropCreate } from '@shared/sessions/interop/http';
import { api } from '@/api/client';
import { keys } from '@/use-query/workspace/keys';
import { sessionSnapshotOptions } from '@/use-query/sessions/use-session-snapshot';
import { diagnosticTargets } from './use-diagnostic-targets';

export function useCreateDiagnosticSession() {
  const client = useQueryClient();
  return useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async (body: InteropCreate & { draftId: string }) => {
      const { target } = await api('/api/interop/sessions', {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(30000),
        schema: interopCreatedSchema,
      });
      void client.invalidateQueries({ queryKey: keys.bootstrap, exact: true });
      if (
        target.engine !== body.engine ||
        target.scope.projectId !== body.projectId ||
        target.scope.worktreeId
      )
        throw new Error('DIAGNOSTIC_CHANGED');
      const [{ session, workspace }, inspection] = await Promise.all([
        client.fetchQuery({
          ...sessionSnapshotOptions(target.sessionId),
          staleTime: 0,
          retry: false,
        }),
        client.fetchQuery({
          ...diagnosticTargets(body.draftId, body.projectId, target.sessionId),
          staleTime: 0,
        }),
      ]);
      if (
        session.id !== target.sessionId ||
        session.status !== 'active' ||
        session.projectId !== body.projectId ||
        workspace ||
        (body.model && session.draft.model !== body.model) ||
        inspection.target?.engine !== body.engine ||
        inspection.target.generation !== target.generation ||
        inspection.target.scope.worktreeId ||
        !inspection.engines.some((e) => e.engine === body.engine && e.available)
      )
        throw new Error('DIAGNOSTIC_CHANGED');
      return target;
    },
  });
}
