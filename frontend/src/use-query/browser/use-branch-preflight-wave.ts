/**
 * @file 执行并行分支编排波次的 Git Preflight 校验。
 * @implementation 调用 preflight 接口检查分支边界与基线状态。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { gitPreflightResultSchema } from '@shared/branch-orchestration';
import { api } from '@/api/client';

export function usePreflightBranchWave(projectId: string) {
  return useMutation({
    mutationFn: (waveId: string) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/preflight?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          schema: gitPreflightResultSchema,
        },
      ),
  });
}
