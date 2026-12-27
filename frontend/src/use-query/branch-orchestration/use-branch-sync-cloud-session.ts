/**
 * @file 持久化回写云端分支任务的真实会话 URL 或重绑标签页 ID。
 * @implementation 调用 PATCH /tasks/:taskId/cloud-session，以首次锁定语义回写 sessionUrl 并同步更新波次详情缓存。
 * @updated 2026-12-25T10:15:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { branchWaveDetailSchema, type SyncCloudSessionRequest } from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useSyncCloudSession(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      taskId,
      payload,
    }: {
      waveId: string;
      taskId: string;
      payload: SyncCloudSessionRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/cloud-session?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'PATCH',
          body: payload,
          schema: branchWaveDetailSchema,
        },
      ),
    onSuccess: (detail, { waveId }) => {
      queryClient.setQueryData(branchWaveKeys.detail(projectId, waveId), detail);
    },
  });
}
