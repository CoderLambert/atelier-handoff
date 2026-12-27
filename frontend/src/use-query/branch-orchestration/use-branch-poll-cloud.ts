/**
 * @file 轮询波次云端会话最新状态与提交进度。
 * @implementation 调用 poll-cloud 接口并回写波次详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  pollWaveCloudSessionsRequestSchema,
  pollWaveCloudSessionsResponseSchema,
  type PollWaveCloudSessionsRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function usePollWaveCloudTasks(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      payload = {},
    }: {
      waveId: string;
      payload?: PollWaveCloudSessionsRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/poll-cloud?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: pollWaveCloudSessionsRequestSchema.parse(payload),
          schema: pollWaveCloudSessionsResponseSchema,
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
