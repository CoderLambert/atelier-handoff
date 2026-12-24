/**
 * @file 触发单个分支任务的独立验证流程。
 * @implementation 调用 verify 接口并更新对应波次详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  verifyBranchTaskRequestSchema,
  verifyBranchTaskResponseSchema,
  type VerifyBranchTaskRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useVerifyBranchTask(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      taskId,
      payload = {},
    }: {
      waveId: string;
      taskId: string;
      payload?: VerifyBranchTaskRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/verify?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: verifyBranchTaskRequestSchema.parse(payload),
          schema: verifyBranchTaskResponseSchema,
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
