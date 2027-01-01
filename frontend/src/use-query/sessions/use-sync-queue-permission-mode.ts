/**
 * @file 提供无活动运行或不可即时切换运行状态下同步队列审批档位的请求封装。
 * @implementation 调用会话队列权限同步接口并刷新会话快照，确保待执行桌面编辑消息跟随最新审批档位。写后同步失效完整快照及当前会话的窗口资料。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import type { RunPermissionModeInput } from '@shared/run/permission-tier';
import { api } from '@/api/client';
import { sessionKeys } from './keys';

const syncQueuePermissionModeResponseSchema = z.looseObject({
  updatedQueued: z.number(),
});

export function useSyncQueuePermissionMode(sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: [...sessionKeys.messageQueue(sessionId), 'permission-mode'] as const,
    scope: { id: `session-queue-permission-mode:${sessionId}` },
    mutationFn: ({ approvalMode, maxSearchChargeFen }: RunPermissionModeInput) =>
      api(`/api/sessions/${encodeURIComponent(sessionId)}/message-queue/permission-mode`, {
        method: 'POST',
        body: {
          approvalMode,
          ...(maxSearchChargeFen !== undefined ? { maxSearchChargeFen } : {}),
        },
        schema: syncQueuePermissionModeResponseSchema,
      }),
    retry: false,
    onSuccess: ({ updatedQueued }) => {
      if (updatedQueued > 0) {
        void client.invalidateQueries({ queryKey: sessionKeys.snapshot(sessionId) });
      }
    },
  });
}
