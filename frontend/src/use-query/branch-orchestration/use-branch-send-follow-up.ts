/**
 * @file 向云端分支任务发送追问或补充指令。
 * @implementation 调用 follow-up 接口并更新对应波次详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  sendCloudTaskFollowUpRequestSchema,
  sendCloudTaskFollowUpResponseSchema,
  type SendCloudTaskFollowUpRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useSendCloudTaskFollowUp(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      taskId,
      payload,
    }: {
      waveId: string;
      taskId: string;
      payload: SendCloudTaskFollowUpRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/follow-up?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: sendCloudTaskFollowUpRequestSchema.parse(payload),
          schema: sendCloudTaskFollowUpResponseSchema,
        },
      ),
    onSuccess: (response) => {
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}
