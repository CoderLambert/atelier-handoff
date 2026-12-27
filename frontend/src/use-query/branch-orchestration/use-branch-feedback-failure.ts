/**
 * @file 将任务验证失败结果回灌到云端分支任务会话。
 * @implementation 调用 feedback-failure 接口并更新波次详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  feedbackTaskFailureRequestSchema,
  sendCloudTaskFollowUpResponseSchema,
  type FeedbackTaskFailureRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useFeedbackTaskFailure(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      taskId,
      payload = {},
    }: {
      waveId: string;
      taskId: string;
      payload?: FeedbackTaskFailureRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/feedback-failure?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: feedbackTaskFailureRequestSchema.parse(payload),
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
