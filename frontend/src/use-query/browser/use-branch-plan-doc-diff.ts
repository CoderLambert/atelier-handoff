/**
 * @file 规划并行波次的设计文档增量差异。
 * @implementation 调用 design-doc-diff 接口计算受影响任务与变更摘要。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import {
  planDesignDocDiffRequestSchema,
  planDesignDocDiffResponseSchema,
  type PlanDesignDocDiffRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';

export function usePlanDesignDocDiff(projectId: string) {
  return useMutation({
    mutationFn: ({
      waveId,
      payload = {},
    }: {
      waveId: string;
      payload?: PlanDesignDocDiffRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/design-doc-diff?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: planDesignDocDiffRequestSchema.parse(payload),
          schema: planDesignDocDiffResponseSchema,
        },
      ),
  });
}
