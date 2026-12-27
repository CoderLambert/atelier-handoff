/**
 * @file 异步启动波次多分支 Dry-Run 预合并与集成测试流程（立即返回实时日志流 streamId）。
 * @implementation 调用 dry-run-merge-start 接口，同步写入日志流元数据与波次详情缓存。
 * @updated 2026-12-26T12:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  dryRunMergeWaveRequestSchema,
  startDryRunMergeWaveResponseSchema,
  type DryRunMergeWaveRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { logStreamKeys } from '@/use-query/log-streams';
import { branchWaveKeys } from './branch-wave-keys';

export function useStartDryRunMergeWave(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ waveId, payload = {} }: { waveId: string; payload?: DryRunMergeWaveRequest }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/dry-run-merge-start?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: dryRunMergeWaveRequestSchema.parse(payload),
          schema: startDryRunMergeWaveResponseSchema,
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
