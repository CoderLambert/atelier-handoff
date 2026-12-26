/**
 * @file 打开或创建当前波次的父分支主工作区协调会话并生成结构化故障上下文草稿。
 * @implementation 调用 coordinator-session 接口，更新波次详情与时间线缓存，返回目标 sessionId 与 draftText 交由前端跳转预填（绝不自动发送）。
 * @updated 2026-12-26T15:40:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  openCoordinatorSessionRequestSchema,
  openCoordinatorSessionResponseSchema,
  type OpenCoordinatorSessionRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';
import { branchWaveKeys } from './branch-wave-keys';

export function useOpenBranchCoordinatorSession(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      payload = {},
    }: {
      waveId: string;
      payload?: OpenCoordinatorSessionRequest;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/coordinator-session?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: openCoordinatorSessionRequestSchema.parse(payload),
          schema: openCoordinatorSessionResponseSchema,
        },
      ),
    onSuccess: (response) => {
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
