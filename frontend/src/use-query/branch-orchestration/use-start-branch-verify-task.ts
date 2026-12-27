/**
 * @file 异步启动单个分支任务的后台隔离验收流程（立即返回实时日志流 streamId）。
 * @implementation 调用 verify-start 接口，把最新波次详情与活跃验收快照写入缓存，不绑死前端弹窗生命周期。
 * @updated 2026-12-26T12:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  startVerifyBranchTaskResponseSchema,
  verifyBranchTaskRequestSchema,
  type VerifyBranchTaskRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { logStreamKeys } from '@/use-query/log-streams';
import { branchWaveKeys } from './branch-wave-keys';

export function useStartVerifyBranchTask(projectId: string) {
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
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/verify-start?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: verifyBranchTaskRequestSchema.parse(payload),
          schema: startVerifyBranchTaskResponseSchema,
        },
      ),
    onSuccess: (response) => {
      queryClient.setQueryData(logStreamKeys.meta(response.streamId), response.meta);
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}
