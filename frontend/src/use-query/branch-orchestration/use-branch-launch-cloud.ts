/**
 * @file 批量发射波次云端任务会话。
 * @implementation 调用 launch-cloud 接口并同步波次列表与详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  launchWaveCloudTasksRequestSchema,
  launchWaveCloudTasksResponseSchema,
  type LaunchWaveCloudTasksRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useLaunchWaveCloudTasks(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ waveId, payload }: { waveId: string; payload: LaunchWaveCloudTasksRequest }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/launch-cloud?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: launchWaveCloudTasksRequestSchema.parse(payload),
          schema: launchWaveCloudTasksResponseSchema,
        },
      ),
    onSuccess: (response) => {
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.list(projectId) });
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}
