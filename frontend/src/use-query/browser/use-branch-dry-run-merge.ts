/**
 * @file 执行并行分支波次的合并演练（Dry-Run Merge）。
 * @implementation 调用 dry-run-merge 接口预检分支间合并冲突矩阵。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import {
  dryRunMergeWaveRequestSchema,
  dryRunMergeWaveResponseSchema,
  type DryRunMergeWaveRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';

export function useDryRunMergeWave(projectId: string) {
  return useMutation({
    mutationFn: ({ waveId, payload = {} }: { waveId: string; payload?: DryRunMergeWaveRequest }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/dry-run-merge?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: dryRunMergeWaveRequestSchema.parse(payload),
          schema: dryRunMergeWaveResponseSchema,
        },
      ),
  });
}
