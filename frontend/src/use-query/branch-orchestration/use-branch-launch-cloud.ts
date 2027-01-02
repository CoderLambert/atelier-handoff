/**
 * @file 批量发射波次云端任务会话。
 * @implementation 按项目跟踪预填前的标签，调用 launch-cloud 并刷新详情、列表与活跃波次。构造单项原页重试请求。
 * @updated 2027-01-02T14:51:46+08:00
 */
import { z } from 'zod';
import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import {
  launchWaveCloudTasksRequestSchema,
  launchWaveCloudTasksResponseSchema,
  type LaunchWaveCloudTasksRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

const launchKey = (projectId: string) =>
  ['branch-orchestration', 'launch-cloud', projectId] as const;
const prefill = z.object({
  payload: z.object({ mode: z.literal('prefill') }),
  existingTabIds: z.array(z.string()),
});

// Keep new views at their native background size until their task is bound.
export function useWavePrefillTabs(projectId: string) {
  return useMutationState({
    filters: { mutationKey: launchKey(projectId), status: 'pending' },
    select: (mutation) => prefill.safeParse(mutation.state.variables).data?.existingTabIds,
  });
}

export function retryPrefillRequest(
  waveId: string,
  taskId: string,
  tabId: string,
  updatedAt: string,
  existingTabIds: string[],
) {
  return {
    waveId,
    existingTabIds,
    payload: {
      providerId: 'gemini-web',
      sessionKind: 'task',
      mode: 'prefill',
      taskIds: [taskId],
      staggerMs: 0,
      retryPrefill: { tabId, updatedAt },
    } satisfies LaunchWaveCloudTasksRequest,
  };
}

export function useLaunchWaveCloudTasks(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: launchKey(projectId),
    mutationFn: ({
      waveId,
      payload,
    }: {
      waveId: string;
      payload: LaunchWaveCloudTasksRequest;
      existingTabIds: string[];
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/launch-cloud?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: launchWaveCloudTasksRequestSchema.parse(payload),
          schema: launchWaveCloudTasksResponseSchema,
        },
      ),
    onSuccess: (response) => {
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.activeSummary(projectId) });
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.list(projectId) });
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}
