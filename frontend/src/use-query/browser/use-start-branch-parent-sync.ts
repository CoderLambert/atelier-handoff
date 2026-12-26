/**
 * @file 异步启动父分支最新提交向活跃子分支的一键流式同步（隔离临时 worktree 内 --no-ff 合并并推送）。
 * @implementation 调用 sync-parent-start 接口立即返回实时日志流 streamId，将流元数据与最新波次详情写入缓存。
 * @updated 2026-12-26T15:40:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  startSyncParentRequestSchema,
  startSyncParentResponseSchema,
  type StartSyncParentRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { logStreamKeys } from '@/use-query/log-streams';
import { branchWaveKeys } from './branch-wave-keys';

export function useStartBranchParentSync(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      payload = { pushRemote: true, reverifyAfterSync: false },
    }: {
      waveId: string;
      payload?: Partial<StartSyncParentRequest>;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/sync-parent-start?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: startSyncParentRequestSchema.parse(payload),
          schema: startSyncParentResponseSchema,
        },
      ),
    onSuccess: (response) => {
      queryClient.setQueryData(logStreamKeys.meta(response.streamId), response.stream);
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
      void queryClient.invalidateQueries({
        queryKey: branchWaveKeys.timelineRoot(projectId, response.detail.wave.id),
      });
    },
  });
}
