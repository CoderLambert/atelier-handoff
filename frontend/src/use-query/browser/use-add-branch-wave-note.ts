/**
 * @file 向并行分支波次时间线追加人工排查备注或根因标签纪要。
 * @implementation 调用 POST timeline/notes 接口并在成功后主动失效当前波次的时间线查询缓存。
 * @updated 2026-12-26T15:40:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createWaveTimelineNoteRequestSchema,
  createWaveTimelineNoteResponseSchema,
  type CreateWaveTimelineNoteRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useAddBranchWaveNote(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ waveId, payload }: { waveId: string; payload: CreateWaveTimelineNoteRequest }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/timeline/notes?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: createWaveTimelineNoteRequestSchema.parse(payload),
          schema: createWaveTimelineNoteResponseSchema,
        },
      ),
    onSuccess: (_response, variables) => {
      void queryClient.invalidateQueries({
        queryKey: branchWaveKeys.timelineRoot(projectId, variables.waveId),
      });
    },
  });
}
