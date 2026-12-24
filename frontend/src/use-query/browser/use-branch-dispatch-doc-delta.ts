/**
 * @file 下发设计文档增量变更到波次内相关任务。
 * @implementation 调用 dispatch-doc-delta 接口并回写波次详情缓存。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  dispatchDesignDocDeltaRequestSchema,
  dispatchDesignDocDeltaResponseSchema,
  type DispatchDesignDocDeltaRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useDispatchDesignDocDelta(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ waveId, payload }: { waveId: string; payload: DispatchDesignDocDeltaRequest }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/dispatch-doc-delta?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: dispatchDesignDocDeltaRequestSchema.parse(payload),
          schema: dispatchDesignDocDeltaResponseSchema,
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
