/**
 * @file 提供运行中即时切换审批档位的请求封装。
 * @implementation 调用运行级权限切换接口并在成功后同步更新会话快照与失效相关运行轨迹缓存。
 * @updated 2026-12-15T00:09:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { RunPermissionModeInput } from '@shared/run/permission-tier';
import { api } from '@/api/client';
import { runResponseSchema } from '@/api/schemas';
import type { Snapshot } from '@/api/types';
import { sessionKeys } from '@/use-query/sessions/keys';
import { runKeys } from './keys';

export interface ChangeRunPermissionModeVariables extends RunPermissionModeInput {
  runId: string;
}

export function useChangeRunPermissionMode() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: runKeys.permissionMode(),
    scope: { id: 'run-permission-mode' },
    mutationFn: ({ runId, approvalMode, maxSearchChargeFen }: ChangeRunPermissionModeVariables) =>
      api(`/api/runs/${encodeURIComponent(runId)}/permission-mode`, {
        method: 'POST',
        body: {
          approvalMode,
          ...(maxSearchChargeFen !== undefined ? { maxSearchChargeFen } : {}),
        },
        schema: runResponseSchema,
      }),
    retry: false,
    onSuccess: ({ run }) => {
      const snapshotKey = sessionKeys.snapshot(run.sessionId);
      client.setQueryData<Snapshot>(snapshotKey, (snapshot) => {
        if (!snapshot) return snapshot;
        return {
          ...snapshot,
          runs: snapshot.runs.map((current) => (current.id === run.id ? run : current)),
        };
      });
      void client.invalidateQueries({ queryKey: snapshotKey, exact: true });
      void client.invalidateQueries({ queryKey: runKeys.trace(run.id) });
    },
  });
}
